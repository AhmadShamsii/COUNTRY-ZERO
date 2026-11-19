import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card } from '@/components/ui';
import { COUNTRIES, PLAYABLE, countryName } from '@/features/countries/registry';
import type { GenerateResult } from '@/lib/engine/generator';
import { CONTINENT_GROUPS, type ContinentGroup, type GameMode } from '@/lib/engine/types';
import { adminApi } from './adminApi';
import { errText, H1, inputCls, Labeled, Msg, Table } from './common';

function runWorker(input: unknown): Promise<{ result: GenerateResult; ms: number }> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      resolve(e.data);
      w.terminate();
    };
    w.onerror = (e) => {
      reject(new Error(e.message));
      w.terminate();
    };
    w.postMessage(input);
  });
}

export function GeneratorPage() {
  const qc = useQueryClient();
  const pool = useQuery({ queryKey: ['admin', 'pool'], queryFn: adminApi.generatorPool });
  const runs = useQuery({ queryKey: ['admin', 'runs'], queryFn: adminApi.generationRuns });
  const [mode, setMode] = useState<GameMode>('world');
  const [continent, setContinent] = useState<ContinentGroup>('europe');
  const [seed, setSeed] = useState(() => `admin-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 7)}`);
  const [hidden, setHidden] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ result: GenerateResult; ms: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const params = { mode, continent: mode === 'continent' ? continent : null, seed, hiddenCountryId: hidden || null };

  const generate = async () => {
    if (!pool.data) return;
    setBusy(true);
    setMsg(null);
    setOut(null);
    try {
      const usage: Record<string, number> = {};
      for (const q of pool.data) usage[q.questionId] = q.usage;
      const registry = COUNTRIES.map((c) => ({ id: c.id, name: c.name, continent: c.continent, playable: c.playable }));
      const res = await runWorker({ registry, questions: pool.data, usage, ...params });
      setOut(res);
      if (!res.result.ok) {
        await adminApi.logGenerationFailure(params, res.result.reasons, res.result.report);
        void runs.refetch();
      }
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!out?.result.ok) return;
    const s = out.result.snapshot;
    setBusy(true);
    try {
      const r = await adminApi.saveChallenge({
        mode: s.mode,
        continent: s.continent,
        hidden_country_id: s.hiddenCountryId,
        seed: s.seed,
        generator_version: s.generatorVersion,
        score: s.score,
        question_version_ids: s.rounds.map((x) => x.versionId),
        report: out.result.report,
      });
      setMsg(r.ok ? { ok: true, text: `Saved challenge ${r.id}. The database re-validated every round.` } : { ok: false, text: `Rejected by server: ${(r.errors ?? []).join(', ')}` });
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  const stmt = new Map((pool.data ?? []).map((q) => [q.versionId, q.statement]));
  const hiddenOptions = PLAYABLE.filter((c) => mode === 'world' || c.continent === continent).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-5">
      <H1>Challenge generator</H1>
      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Labeled label="Mode">
            <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as GameMode)}>
              <option value="world">World</option>
              <option value="continent">Continent</option>
            </select>
          </Labeled>
          {mode === 'continent' && (
            <Labeled label="Continent">
              <select className={inputCls} value={continent} onChange={(e) => setContinent(e.target.value as ContinentGroup)}>
                {CONTINENT_GROUPS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Labeled>
          )}
          <Labeled label="Seed (same seed → same challenge)">
            <input className={inputCls} value={seed} onChange={(e) => setSeed(e.target.value)} />
          </Labeled>
          <Labeled label="Hidden country (optional)">
            <select className={inputCls} value={hidden} onChange={(e) => setHidden(e.target.value)}>
              <option value="">Any (generator chooses)</option>
              {hiddenOptions.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Labeled>
        </div>
        <p className="text-xs text-[var(--muted)]">Pool: {pool.data?.length ?? '…'} published question versions.</p>
        <div className="flex gap-2">
          <Button onClick={generate} disabled={busy || !pool.data} data-testid="gen-run">{busy ? 'Working…' : 'Generate preview'}</Button>
          {out?.result.ok && <Button variant="secondary" onClick={save} disabled={busy} data-testid="gen-save">Save challenge</Button>}
        </div>
        <Msg m={msg} />
      </Card>

      {out && !out.result.ok && (
        <Card>
          <h2 className="mb-2 font-bold text-[var(--danger)]">Generation failed ({out.ms} ms)</h2>
          <ul className="list-disc ps-5 text-sm">{out.result.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          <p className="mt-2 text-xs text-[var(--muted)]">Tried {out.result.report.hiddenTried} hidden countries, {out.result.report.nodesExplored} search nodes. The failure was logged.</p>
        </Card>
      )}
      {out?.result.ok && (
        <Card className="space-y-3" data-testid="gen-preview">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-bold">Preview</h2>
            <Badge tone="accent">Hidden: {countryName(out.result.snapshot.hiddenCountryId, 'en')}</Badge>
            <Badge>{out.result.snapshot.initialCountryIds.length} countries</Badge>
            <Badge>{out.result.snapshot.rounds.length} rounds</Badge>
            <Badge>score {out.result.snapshot.score.toFixed(2)}</Badge>
            <span className="text-xs text-[var(--muted)]">{out.ms} ms · {out.result.report.nodesExplored} nodes</span>
          </div>
          <Table head={['#', 'Statement', 'Cat.', 'Diff.', 'Active', 'Eliminated', 'Left']}>
            {out.result.snapshot.rounds.map((r) => (
              <tr key={r.roundNo}>
                <td>{r.roundNo}</td>
                <td>{stmt.get(r.versionId)}</td>
                <td className="text-xs">{r.category}</td>
                <td>{r.difficulty}</td>
                <td className="tabular-nums">{r.activeBefore.length}</td>
                <td className="tabular-nums" title={r.eliminated.map((c) => countryName(c, 'en')).join(', ')}>{r.eliminated.length}</td>
                <td className="tabular-nums">{r.activeBefore.length - r.eliminated.length}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      <Card>
        <h2 className="mb-2 font-bold">Recent generation runs</h2>
        <ul className="space-y-1 text-xs">
          {(runs.data ?? []).map((r) => (
            <li key={r.id}>
              <span className={r.ok ? 'text-[var(--teal)]' : 'text-[var(--danger)]'}>{r.ok ? 'ok' : 'failed'}</span> · {new Date(r.created_at).toLocaleString()} · {String(r.params.mode ?? '')} {String(r.params.continent ?? '')} {String(r.params.seed ?? '')}
              {!r.ok && ` · ${(r.failure_reasons ?? []).join(', ')}`}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
