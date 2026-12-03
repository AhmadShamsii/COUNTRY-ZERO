import { statementForRound } from '@/lib/statementCount';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { PLAYABLE, countryName } from '@/features/countries/registry';
import { DEFAULT_CONFIG } from '@/lib/engine/config';
import type { GenerateResult, GeneratorPreferences, TraceCandidate, TraceRound } from '@/lib/engine/generator';
import { CONTINENT_GROUPS, type ContinentGroup, type GameMode } from '@/lib/engine/types';
import { adminApi } from './adminApi';
import { errText, H1, inputCls, Labeled, Msg, Table } from './common';
import { engineText, runEngine, usageOf } from './engineClient';

const CONT: Record<ContinentGroup, string> = { asia: 'Asia', europe: 'Europe', africa: 'Africa', americas_oceania: 'Americas & Oceania' };
const WEIGHTS: [number, string][] = [
  [0, 'off'],
  [0.5, 'less'],
  [1, 'normal'],
  [1.5, 'more'],
  [2, 'much more'],
];

/** Question Algorithm explorer: runs the live generator in simulation mode and explains every decision. */
export function AlgorithmPage() {
  const pool = useQuery({ queryKey: ['admin', 'pool'], queryFn: adminApi.generatorPool });
  const groups = useQuery({ queryKey: ['admin', 'groups'], queryFn: adminApi.groups });
  const [mode, setMode] = useState<GameMode>('world');
  const [continent, setContinent] = useState<ContinentGroup>('europe');
  const [hidden, setHidden] = useState('');
  const [seed, setSeed] = useState(() => `explore-${Math.random().toString(36).slice(2, 8)}`);
  const [rounds, setRounds] = useState(0);
  const [dMin, setDMin] = useState(1);
  const [dMax, setDMax] = useState(4);
  const [minPct, setMinPct] = useState('');
  const [maxPct, setMaxPct] = useState('');
  const [variety, setVariety] = useState(1);
  const [novelty, setNovelty] = useState(1);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ result: GenerateResult; ms: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const cfg = DEFAULT_CONFIG.modes[mode];
  const poolGroups = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of pool.data ?? []) m.set(q.group ?? q.category, (m.get(q.group ?? q.category) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [pool.data]);
  const gName = (id: string) => groups.data?.find((g) => g.id === id)?.name ?? id;
  const hiddenOptions = PLAYABLE.filter((c) => (mode === 'world' || c.continent === continent) && !DEFAULT_CONFIG.neverHidden.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name));

  const run = async () => {
    if (!pool.data) return;
    setBusy(true);
    setMsg(null);
    setOut(null);
    const preferences: GeneratorPreferences = {
      difficultyMin: dMin,
      difficultyMax: dMax,
      variety,
      novelty,
      groupWeights: weights,
      ...(rounds ? { rounds } : {}),
      ...(minPct !== '' ? { minPct: Number(minPct) } : {}),
      ...(maxPct !== '' ? { maxPct: Number(maxPct) } : {}),
    };
    try {
      setOut(
        await runEngine({
          questions: pool.data,
          usage: usageOf(pool.data),
          mode,
          continent: mode === 'continent' ? continent : null,
          seed,
          hiddenCountryId: hidden || null,
          preferences,
          trace: true,
        }),
      );
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  if (pool.isLoading) return <PageSpinner />;
  if (pool.error) return <ErrorBox error={pool.error} onRetry={() => pool.refetch()} />;
  const r = out?.result;
  const trace = r?.trace;

  return (
    <div className="space-y-5" data-testid="algorithm">
      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Labeled label="Game mode">
            <select className={inputCls} value={mode} onChange={(e) => { setMode(e.target.value as GameMode); setHidden(''); setRounds(0); }} data-testid="algo-mode">
              <option value="world">World</option>
              <option value="continent">Continent</option>
            </select>
          </Labeled>
          {mode === 'continent' && (
            <Labeled label="Continent">
              <select className={inputCls} value={continent} onChange={(e) => { setContinent(e.target.value as ContinentGroup); setHidden(''); }}>
                {CONTINENT_GROUPS.map((c) => (
                  <option key={c} value={c}>
                    {CONT[c]}
                  </option>
                ))}
              </select>
            </Labeled>
          )}
          <Labeled label="Hidden country">
            <select className={inputCls} value={hidden} onChange={(e) => setHidden(e.target.value)} data-testid="algo-hidden">
              <option value="">Engine chooses</option>
              {hiddenOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label={`Rounds (${cfg.minRounds}–${cfg.maxRounds})`}>
            <select className={inputCls} value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
              <option value={0}>Engine chooses</option>
              {Array.from({ length: cfg.maxRounds - cfg.minRounds + 1 }, (_, i) => cfg.minRounds + i).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Difficulty from">
            <select className={inputCls} value={dMin} onChange={(e) => setDMin(Number(e.target.value))}>
              {[1, 2, 3, 4].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Difficulty to">
            <select className={inputCls} value={dMax} onChange={(e) => setDMax(Number(e.target.value))}>
              {[1, 2, 3, 4].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Min elimination % per round" hint="Blank = stage defaults">
            <input className={inputCls} type="number" min={0} max={100} value={minPct} onChange={(e) => setMinPct(e.target.value)} placeholder="any" />
          </Labeled>
          <Labeled label="Max elimination % per round" hint="Blank = stage defaults">
            <input className={inputCls} type="number" min={0} max={100} value={maxPct} onChange={(e) => setMaxPct(e.target.value)} placeholder="any" />
          </Labeled>
          <Labeled label={`Category variety (${variety})`} hint="How strongly repeats are avoided">
            <input type="range" min={0} max={2} step={0.5} value={variety} onChange={(e) => setVariety(Number(e.target.value))} className="w-full accent-[var(--primary)]" />
          </Labeled>
          <Labeled label={`Novelty (${novelty})`} hint="How strongly often-used questions are avoided">
            <input type="range" min={0} max={2} step={0.5} value={novelty} onChange={(e) => setNovelty(Number(e.target.value))} className="w-full accent-[var(--primary)]" />
          </Labeled>
          <Labeled label="Seed">
            <input className={inputCls} value={seed} onChange={(e) => setSeed(e.target.value)} />
          </Labeled>
        </div>
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Category preferences ({poolGroups.length} groups in the published pool)</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {poolGroups.map(([g, n]) => (
              <label key={g} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--chip)] px-2 py-1 text-sm">
                <span>
                  {gName(g)} <span className="text-xs text-[var(--muted)]">({n})</span>
                </span>
                <select className="rounded bg-[var(--input)] px-1 text-xs" value={weights[g] ?? 1} onChange={(e) => setWeights({ ...weights, [g]: Number(e.target.value) })}>
                  {WEIGHTS.map(([w, l]) => (
                    <option key={w} value={w}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-[var(--muted)]">Preferences only change ranking. Hard rules (never eliminate the hidden country, no missing data, valid final round) always apply.</p>
        </details>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void run()} disabled={busy || !pool.data?.length} data-testid="algo-run">
            {busy ? <span className="cz-spinner" aria-hidden /> : null}
            {busy ? 'Simulating…' : 'Run simulation'}
          </Button>
          <span className="text-xs text-[var(--muted)]">{pool.data?.length ?? 0} published questions. Uses the same engine as challenge generation; nothing is saved.</span>
        </div>
        <Msg m={msg} />
      </Card>

      {r && !r.ok && (
        <Card data-testid="algo-failed">
          <h2 className="mb-2 font-bold text-[var(--danger)]">No valid challenge with these settings</h2>
          <ul className="list-disc ps-5 text-sm">
            {r.reasons.map((x) => (
              <li key={x}>{engineText(x)}</li>
            ))}
          </ul>
          {r.report.exhausted && (
            <p className="mt-2 text-sm" data-testid="algo-exhausted">
              Ran out at round {r.report.exhausted.round} of {r.report.exhausted.plannedRounds} (tier {r.report.exhausted.tier}) in the {r.report.exhausted.pool.replace(/_/g, ' ')} pool:{' '}
              {r.report.exhausted.usable} published question(s) fit that tier.
            </p>
          )}
          {r.report.failures.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs">
              {r.report.failures.slice(0, 20).map((f) => (
                <li key={f.hidden}>
                  {countryName(f.hidden, 'en')}: {engineText(f.reason)}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {trace && trace.excluded.length > 0 && (
        <Card>
          <details>
            <summary className="cursor-pointer font-bold">Removed before the search ({trace.excluded.length})</summary>
            <RejectedList items={trace.excluded} />
          </details>
        </Card>
      )}

      {r?.ok && trace && (
        <>
          <Card className="space-y-3" data-testid="algo-summary">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold">Chosen sequence</h2>
              <Badge tone="accent">Hidden: {countryName(r.snapshot.hiddenCountryId, 'en')}</Badge>
              <Badge>{trace.poolSize} countries at start</Badge>
              <Badge>{trace.rounds.length} rounds</Badge>
              <Badge>sequence score {r.snapshot.score.toFixed(2)}</Badge>
              {trace.startingPoints !== undefined && (
                <span data-testid="algo-budget">
                  <Badge>
                    {trace.startingPoints} starting points · a typical player is expected to lose about {trace.typicalExpectedLoss}
                  </Badge>
                </span>
              )}
              {(r.report.sequencesRejected ?? 0) > 0 && <Badge tone="warn">{r.report.sequencesRejected} sequences rejected by the point-budget check</Badge>}
              <span className="text-xs text-[var(--muted)]">
                {out!.ms} ms · {r.report.hiddenTried} hidden tried · {r.report.solutionsFound} valid sequences compared
              </span>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <Distribution title="Category groups" data={trace.groupDistribution} label={gName} />
              <Distribution title="Categories" data={trace.categoryDistribution} />
              <div>
                <p className="mb-1 text-xs font-semibold text-[var(--muted)]">Difficulty progression</p>
                <div className="flex h-24 items-end gap-1" aria-label={`Difficulty by round: ${trace.difficulty.join(', ')}`}>
                  {trace.difficulty.map((d, i) => (
                    <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-0.5">
                      <div className="w-full rounded-t bg-[var(--primary)]" style={{ height: `${d * 14}px` }} />
                      <span className="text-[10px] tabular-nums">{d}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <Table head={['#', 'Question', 'Group', 'Diff.', 'Active', 'Eliminated', '%', 'Left']}>
              {trace.rounds.map((t) => (
                <tr key={t.roundNo}>
                  <td>{t.roundNo}</td>
                  <td>{statementForRound(t.chosen.statement, t.chosen.eliminated)}</td>
                  <td className="text-xs">{gName(t.chosen.group)}</td>
                  <td>{t.chosen.difficulty}</td>
                  <td className="tabular-nums">{t.activeBefore}</td>
                  <td className="tabular-nums">{t.eliminated}</td>
                  <td className="tabular-nums">{t.pct}</td>
                  <td className="tabular-nums">{t.remaining}</td>
                </tr>
              ))}
            </Table>
            <p className="text-xs text-[var(--muted)]">
              Final-round suitability: {trace.finalCandidates} question(s) are hard enough and keep the hidden country, and{' '}
              {trace.rounds[trace.rounds.length - 1]?.eligible.length ?? 0} of them leave exactly the hidden country from the final pool. Hidden-country compatibility: no chosen question
              eliminates it or lacks data for it.
            </p>
          </Card>
          {trace.rounds.map((t) => (
            <RoundCard key={t.roundNo} t={t} gName={gName} />
          ))}
        </>
      )}
    </div>
  );
}

function Distribution({ title, data, label = (x: string) => x }: { title: string; data: Record<string, number>; label?: (x: string) => string }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map(([, n]) => n));
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-[var(--muted)]">{title}</p>
      <ul className="space-y-1 text-xs">
        {entries.map(([k, n]) => (
          <li key={k} className="flex items-center gap-2">
            <span className="w-32 shrink-0 truncate">{label(k)}</span>
            <span className="h-2 rounded bg-[var(--teal)]" style={{ width: `${(n / max) * 60}%` }} />
            <span className="tabular-nums">{n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RoundCard({ t, gName }: { t: TraceRound; gName: (g: string) => string }) {
  return (
    <Card className="space-y-2" data-testid="algo-round">
      <div className="flex flex-wrap items-center gap-2">
        <H1>
          Round {t.roundNo}
          {t.isFinal ? ' · final' : ''}
        </H1>
        <span className="text-xs text-[var(--muted)]">
          {t.activeBefore} active → {t.remaining} left · tier {t.tier} (max {t.cap} countries)
          {!t.isFinal ? ` · ideal ${t.idealPct}%` : ''}
        </span>
      </div>
      <p className="font-semibold">{statementForRound(t.chosen.statement, t.chosen.eliminated)}</p>
      <ul className="list-disc ps-5 text-sm">
        {t.why.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <details>
        <summary className="cursor-pointer text-sm">Eligible here ({t.eligible.length}), best first</summary>
        <ul className="mt-1 space-y-0.5 text-xs">
          {t.eligible.slice(0, 15).map((e) => (
            <li key={e.versionId} className={e.versionId === t.chosen.versionId ? 'font-bold' : ''}>
              {e.rank?.toFixed(2)} · {statementForRound(e.statement, e.eliminated)} <span className="text-[var(--muted)]">({gName(e.group)}, d{e.difficulty}, {e.eliminated} = {e.pct}%)</span>
            </li>
          ))}
        </ul>
      </details>
      <details>
        <summary className="cursor-pointer text-sm">Rejected here ({t.rejected.length}), with reasons</summary>
        <RejectedList items={t.rejected} />
      </details>
    </Card>
  );
}

function RejectedList({ items }: { items: TraceCandidate[] }) {
  const by = new Map<string, TraceCandidate[]>();
  for (const i of items) by.set(i.reason ?? 'other', [...(by.get(i.reason ?? 'other') ?? []), i]);
  return (
    <div className="mt-2 space-y-2 text-xs">
      {[...by.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([reason, list]) => (
          <div key={reason}>
            <p className="font-semibold">
              {engineText(reason)} <span className="tabular-nums text-[var(--muted)]">({list.length})</span>
            </p>
            <ul className="ms-3 list-disc ps-3 text-[var(--muted)]">
              {list.slice(0, 8).map((q) => (
                <li key={q.versionId}>{q.statement}</li>
              ))}
              {list.length > 8 && <li>…and {list.length - 8} more</li>}
            </ul>
          </div>
        ))}
    </div>
  );
}
