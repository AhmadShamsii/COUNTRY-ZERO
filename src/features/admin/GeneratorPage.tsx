import { statementForRound } from '@/lib/statementCount';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card } from '@/components/ui';
import { PLAYABLE, countryName } from '@/features/countries/registry';
import { DEFAULT_CONFIG } from '@/lib/engine/config';
import type { GenerateResult } from '@/lib/engine/generator';
import { CONTINENT_GROUPS, type ContinentGroup, type GameMode } from '@/lib/engine/types';
import { adminApi } from './adminApi';
import { errText, H1, inputCls, Labeled, Msg, Table } from './common';
import { engineText, runEngine, usageOf, VALIDATION_CHECKS } from './engineClient';

export function GeneratorPage() {
  const qc = useQueryClient();
  const pool = useQuery({ queryKey: ['admin', 'pool'], queryFn: adminApi.generatorPool });
  const runs = useQuery({ queryKey: ['admin', 'runs'], queryFn: adminApi.generationRuns });
  const existing = useQuery({ queryKey: ['admin', 'challenges'], queryFn: adminApi.challenges });
  const [mode, setMode] = useState<GameMode>('world');
  const [continent, setContinent] = useState<ContinentGroup>('europe');
  const [seed, setSeed] = useState(() => `admin-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 7)}`);
  const [hidden, setHidden] = useState('');
  const [dMin, setDMin] = useState(1);
  const [dMax, setDMax] = useState(4);
  const [rounds, setRounds] = useState(0);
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
      const preferences = { difficultyMin: dMin, difficultyMax: dMax, ...(rounds ? { rounds } : {}) };
      // A seed can lead to no valid sequence (the pool is small and the rules are strict). Without a fixed hidden
      // country, try two derived seeds before reporting a failure; the seed actually used is shown and kept.
      const seeds = hidden ? [seed] : [seed, `${seed}-2`, `${seed}-3`];
      // New hidden country whenever possible: hidden countries of the 30 latest challenges in this pool are tried last.
      const recentHidden = (existing.data ?? [])
        .filter((c) => c.mode === mode && (mode === 'world' || c.continent === continent))
        .slice(0, 30)
        .map((c) => c.hidden_country_id);
      let res = null;
      let used = seed;
      for (const s of seeds) {
        used = s;
        res = await runEngine({ questions: pool.data, usage: usageOf(pool.data), recentHidden, ...params, seed: s, preferences });
        if (res.result.ok) break;
      }
      setOut(res);
      if (res && used !== seed && res.result.ok) {
        setSeed(used);
        setMsg({ ok: true, text: `Seed ${seed} found no valid sequence, so seed ${used} was used.` });
      }
      if (res && !res.result.ok) {
        await adminApi.logGenerationFailure({ ...params, seed: used }, res.result.reasons, res.result.report);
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
      <H1>Generate and validate</H1>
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
        <div className="grid gap-3 sm:grid-cols-4">
          <Labeled label="Lowest difficulty">
            <select className={inputCls} value={dMin} onChange={(e) => setDMin(Number(e.target.value))}>
              {[1, 2, 3, 4].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Labeled>
          <Labeled label="Highest difficulty">
            <select className={inputCls} value={dMax} onChange={(e) => setDMax(Number(e.target.value))}>
              {[1, 2, 3, 4].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Labeled>
          <Labeled label="Rounds" hint={`${mode === 'world' ? 'World' : 'Continent'}: ${DEFAULT_CONFIG.modes[mode].minRounds} to ${DEFAULT_CONFIG.modes[mode].maxRounds}`}>
            <select className={inputCls} value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
              <option value={0}>Engine chooses</option>
              {Array.from({ length: DEFAULT_CONFIG.modes[mode].maxRounds - DEFAULT_CONFIG.modes[mode].minRounds + 1 }, (_, i) => DEFAULT_CONFIG.modes[mode].minRounds + i).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Labeled>
        </div>
        <p className="text-xs text-[var(--muted)]">Pool: {pool.data?.length ?? '…'} published question versions. Saving re-checks everything on the server; an invalid challenge cannot be saved.</p>
        <div className="flex gap-2">
          <Button onClick={generate} disabled={busy || !pool.data} data-testid="gen-run">{busy ? 'Working…' : 'Generate preview'}</Button>
          {out?.result.ok && <Button variant="secondary" onClick={save} disabled={busy} data-testid="gen-save">Save challenge</Button>}
          <Button
            variant="secondary"
            disabled={!pool.data}
            title="Save the pool as JSON for pnpm questions:gaps"
            onClick={() => {
              const url = URL.createObjectURL(new Blob([JSON.stringify(pool.data)], { type: 'application/json' }));
              const a = document.createElement('a');
              a.href = url;
              a.download = 'pool.json';
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download pool
          </Button>
        </div>
        <Msg m={msg} />
      </Card>

      {out && !out.result.ok && (
        <Card>
          <h2 className="mb-2 font-bold text-[var(--danger)]">Generation failed ({out.ms} ms)</h2>
          <ul className="list-disc ps-5 text-sm" data-testid="gen-errors">{out.result.reasons.map((r) => <li key={r}>{engineText(r)} <span className="text-xs text-[var(--muted)]">({r})</span></li>)}</ul>
          {out.result.report.failures.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer">Why each hidden country failed ({out.result.report.failures.length})</summary>
              <ul className="mt-1 space-y-0.5">
                {out.result.report.failures.slice(0, 40).map((f) => <li key={f.hidden}>{countryName(f.hidden, 'en')}: {engineText(f.reason)}</li>)}
              </ul>
            </details>
          )}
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
                <td>{statementForRound(stmt.get(r.versionId), r.eliminated.length)}</td>
                <td className="text-xs">{r.category}</td>
                <td>{r.difficulty}</td>
                <td className="tabular-nums">{r.activeBefore.length}</td>
                <td className="tabular-nums" title={r.eliminated.map((c) => countryName(c, 'en')).join(', ')}>{r.eliminated.length}</td>
                <td className="tabular-nums">{r.activeBefore.length - r.eliminated.length}</td>
              </tr>
            ))}
          </Table>
          <div data-testid="gen-checks">
            <p className="mb-1 text-sm font-semibold text-[var(--teal)]">Validation passed</p>
            <ul className="grid gap-1 text-xs sm:grid-cols-2">
              {VALIDATION_CHECKS.map((c) => <li key={c}>✓ {c}</li>)}
            </ul>
          </div>
        </Card>
      )}

      <Card>
        <h2 className="mb-2 font-bold">Recent generation runs</h2>
        <ul className="space-y-1 text-xs">
          {(runs.data ?? []).map((r) => (
            <li key={r.id}>
              <span className={r.ok ? 'text-[var(--teal)]' : 'text-[var(--danger)]'}>{r.ok ? 'ok' : 'failed'}</span> · {new Date(r.created_at).toLocaleString()} · {String(r.params.mode ?? '')} {String(r.params.continent ?? '')} {String(r.params.seed ?? '')}
              {!r.ok && ` · ${(r.failure_reasons ?? []).map(engineText).join(' ')}`}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
