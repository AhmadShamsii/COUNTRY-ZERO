import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi } from './adminApi';
import { H1, inputCls, Stat } from './common';

interface Day { day: string; active: number; games: number; won: number; new_players: number }
interface ModeStats {
  games: number; games_today: number; players: number; players_today: number; repeat_players: number; won: number; lost: number; in_progress: number;
  win_rate: number | null; accuracy: number | null; median_minutes: number | null;
}
const CONTINENT: Record<string, string> = { europe: 'Europe', africa: 'Africa', americas: 'Americas', asia_oceania: 'Asia & Oceania' };
const mins = (n: number | null) => (n == null ? '—' : `${n} min`);

export interface Insights {
  tz: string; today: string; window_days: number;
  players: { total: number; registered: number; guests: number; new_today: number; new_in_window: number; accounts: number; guest_accounts: number; never_played: number; never_played_registered: number; repeat: number; repeat_rate: number | null };
  modes: Record<'world' | 'continent', ModeStats>;
  active: { today: number; yesterday: number; last_7: number; last_30: number; returning_today: number };
  games: {
    total: number; today: number; in_window: number; finished: number; won: number; lost: number; in_progress: number;
    win_rate: number | null; avg_accuracy: number | null; median_minutes: number | null;
  };
  daily: Day[];
  loyalty: { bucket: string; players: number }[];
  hours: { hour: number; games: number }[];
  top_players: { display_name: string; user_ref: string; guest: boolean; games: number; days_played: number; wins: number; losses: number; accuracy: number | null; last_played: string }[];
  challenges: { mode: string; continent: string | null; day: string | null; slot: number | null; games: number; players: number; finished: number; wins: number; win_rate: number | null; accuracy: number | null }[];
}

const pct = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n * 1000) / 10}%`);
const shortDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();

/** Vertical bar chart in plain SVG. `parts` stacks up to two series (bottom first). */
function BarChart({ rows, label, parts, height = 140 }: {
  rows: { key: string; tick: string; values: number[]; tip: string }[];
  label: string; parts: { name: string; color: string }[]; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.values.reduce((s, v) => s + v, 0)));
  const w = 100 / Math.max(rows.length, 1);
  const tickEvery = Math.ceil(rows.length / 8);
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
        <span className="min-h-4 tabular-nums">{hover != null ? rows[hover].tip : `Max ${max}`}</span>
        {parts.length > 1 && (
          <span className="flex gap-3">
            {parts.map((p) => <span key={p.name} className="flex items-center gap-1"><i className="inline-block size-2.5 rounded-sm" style={{ background: p.color }} />{p.name}</span>)}
          </span>
        )}
      </div>
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        <line x1="0" x2="100" y1={height - 0.5} y2={height - 0.5} stroke="currentColor" strokeOpacity="0.15" vectorEffect="non-scaling-stroke" />
        {rows.map((r, i) => {
          let y = height;
          return (
            <g key={r.key} onMouseEnter={() => setHover(i)}>
              <rect x={i * w} y="0" width={w} height={height} fill="currentColor" fillOpacity={hover === i ? 0.06 : 0} />
              {r.values.map((v, j) => {
                const h = (v / max) * (height - 4);
                y -= h;
                return h > 0 ? <rect key={j} x={i * w + w * 0.15} y={y} width={w * 0.7} height={Math.max(h - (j > 0 ? 1 : 0), 0.5)} rx="0.6" fill={parts[j].color} /> : null;
              })}
              <title>{r.tip}</title>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex text-[10px] text-[var(--muted)]">
        {rows.map((r, i) => <span key={r.key} className="flex-1 truncate text-center">{i % tickEvery === 0 ? r.tick : ''}</span>)}
      </div>
    </div>
  );
}

/** Horizontal bars for small categorical breakdowns. */
function HBars({ rows }: { rows: { label: string; value: number; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-[var(--muted)]">No data yet</p>;
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[100px_1fr_auto] items-center gap-2" title={`${r.label}: ${r.value}${r.note ? ` (${r.note})` : ''}`}>
          <span className="truncate">{r.label}</span>
          <span className="h-2.5 rounded-full bg-[var(--primary)]" style={{ width: `${Math.max((r.value / max) * 100, 2)}%` }} aria-hidden />
          <span className="text-end tabular-nums">{r.value}{r.note && <span className="ms-1 text-xs text-[var(--muted)]">{r.note}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

const th = 'px-2 py-1.5 text-start font-semibold text-[var(--muted)]';
const td = 'px-2 py-1.5 tabular-nums';

export function InsightsPage() {
  const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ['admin', 'insights', days, tz], queryFn: () => adminApi.insights(days, tz), staleTime: 60_000 });
  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const { players: p, active: a, games: g } = d;
  return (
    <div className="space-y-5" data-testid="admin-insights">
      <H1 actions={
        <select className={inputCls} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Time range">
          {[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}
        </select>
      }>Dashboard</H1>
      <p className="-mt-3 max-w-3xl text-xs text-[var(--muted)]">Days are counted in {d.tz}. Admin accounts are left out. A “player” is anyone who played at least one game. Guests have no login, so the same person on a new browser or after clearing data counts as a new guest.</p>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--muted)]">Players</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Players (played 1+ game)" value={p.total} />
          <Stat label="Registered / guest players" value={`${p.registered} / ${p.guests}`} />
          <Stat label="New players today" value={p.new_today} />
          <Stat label={`New players in ${d.window_days} days`} value={p.new_in_window} />
          <Stat label="Active today" value={a.today} />
          <Stat label="Active yesterday" value={a.yesterday} />
          <Stat label="Active last 7 days" value={a.last_7} />
          <Stat label="Active last 30 days" value={a.last_30} />
          <Stat label="Repeat players (2+ days)" value={p.repeat} />
          <Stat label="Repeat rate" value={pct(p.repeat_rate)} />
          <Stat label="Returning today" value={a.returning_today} />
          <Stat label="Visits that never played" value={p.never_played} />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--muted)]">Games</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Total games" value={g.total} />
          <Stat label="Games today" value={g.today} />
          <Stat label={`Games in ${d.window_days} days`} value={g.in_window} />
          <Stat label="In progress" value={g.in_progress} />
          <Stat label="Won / lost" value={`${g.won} / ${g.lost}`} />
          <Stat label="Win rate" value={pct(g.win_rate)} />
          <Stat label="Average accuracy" value={pct(g.avg_accuracy)} />
          <Stat label="Typical game length (median)" value={mins(g.median_minutes)} />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--muted)]">By mode</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {([['world', 'World (daily)'], ['continent', 'Continents']] as const).map(([k, label]) => {
            const m = d.modes[k];
            return (
              <Card key={k}>
                <h3 className="mb-3 font-bold">{label}</h3>
                <div className="grid grid-cols-2 gap-3">
                  <Stat label="Games / today" value={`${m.games} / ${m.games_today}`} />
                  <Stat label="Players / today" value={`${m.players} / ${m.players_today}`} />
                  <Stat label="Repeat players" value={m.repeat_players} />
                  <Stat label="Won / lost / unfinished" value={`${m.won} / ${m.lost} / ${m.in_progress}`} />
                  <Stat label="Win rate" value={pct(m.win_rate)} />
                  <Stat label="Accuracy" value={pct(m.accuracy)} />
                  <Stat label="Typical length" value={mins(m.median_minutes)} />
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-bold">Active players per day</h2>
          <BarChart label="Active players per day" parts={[{ name: 'Active players', color: 'var(--teal)' }]}
            rows={d.daily.map((x) => ({ key: x.day, tick: shortDay(x.day), values: [x.active], tip: `${shortDay(x.day)}: ${x.active} active, ${x.new_players} new` }))} />
        </Card>
        <Card>
          <h2 className="mb-2 font-bold">Games per day</h2>
          <BarChart label="Games per day, won and not won" parts={[{ name: 'Won', color: 'var(--teal)' }, { name: 'Not won', color: 'var(--primary)' }]}
            rows={d.daily.map((x) => ({ key: x.day, tick: shortDay(x.day), values: [x.won, x.games - x.won], tip: `${shortDay(x.day)}: ${x.games} games, ${x.won} won` }))} />
        </Card>
        <Card>
          <h2 className="mb-2 font-bold">New players per day</h2>
          <BarChart label="New players per day" parts={[{ name: 'New players', color: 'var(--gold)' }]}
            rows={d.daily.map((x) => ({ key: x.day, tick: shortDay(x.day), values: [x.new_players], tip: `${shortDay(x.day)}: ${x.new_players} new players` }))} />
        </Card>
        <Card>
          <h2 className="mb-2 font-bold">Games by hour of day</h2>
          <BarChart label="Games by hour of day" parts={[{ name: 'Games', color: 'var(--primary)' }]}
            rows={d.hours.map((h) => ({ key: String(h.hour), tick: `${h.hour}h`, values: [h.games], tip: `${String(h.hour).padStart(2, '0')}:00–${String(h.hour).padStart(2, '0')}:59: ${h.games} games` }))} />
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-bold">How many days players came back</h2>
          <HBars rows={d.loyalty.map((l) => ({ label: l.bucket, value: l.players }))} />
        </Card>
        <Card>
          <h2 className="mb-3 font-bold">Continent games by continent</h2>
          <HBars rows={d.challenges.filter((c) => c.mode === 'continent').map((c) => ({ label: CONTINENT[c.continent ?? ''] ?? c.continent ?? '', value: c.games, note: `${pct(c.win_rate)} won` }))} />
        </Card>
      </div>

      <Card className="overflow-x-auto">
        <h2 className="mb-3 font-bold">Most active players</h2>
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="border-b border-fg/10"><th className={th}>Player</th><th className={th}>Games</th><th className={th}>Days played</th><th className={th}>Won / lost</th><th className={th}>Accuracy</th><th className={th}>Last played</th></tr></thead>
          <tbody>
            {d.top_players.map((t) => (
              <tr key={t.user_ref} className="border-b border-fg/5">
                <td className="px-2 py-1.5">{t.display_name} <span className="text-xs text-[var(--muted)]">{t.user_ref}</span>{t.guest && <Badge className="ms-1">guest</Badge>}</td>
                <td className={td}>{t.games}</td><td className={td}>{t.days_played}</td><td className={td}>{t.wins} / {t.losses}</td>
                <td className={td}>{pct(t.accuracy)}</td><td className={td}>{new Date(t.last_played).toLocaleString()}</td>
              </tr>
            ))}
            {!d.top_players.length && <tr><td className="px-2 py-3 text-[var(--muted)]" colSpan={6}>No games yet</td></tr>}
          </tbody>
        </table>
      </Card>

      <Card className="overflow-x-auto">
        <h2 className="mb-3 font-bold">Challenges played (last {d.window_days} days)</h2>
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="border-b border-fg/10"><th className={th}>Challenge</th><th className={th}>Games</th><th className={th}>Players</th><th className={th}>Finished</th><th className={th}>Win rate</th><th className={th}>Accuracy</th></tr></thead>
          <tbody>
            {d.challenges.map((c, i) => (
              <tr key={i} className="border-b border-fg/5">
                <td className="px-2 py-1.5">{c.mode === 'world' ? `World · ${c.day ? shortDay(c.day) : ''} · challenge ${c.slot}` : `Continents · ${CONTINENT[c.continent ?? ''] ?? c.continent}`}</td>
                <td className={td}>{c.games}</td><td className={td}>{c.players}</td><td className={td}>{c.finished}</td><td className={td}>{pct(c.win_rate)}</td><td className={td}>{pct(c.accuracy)}</td>
              </tr>
            ))}
            {!d.challenges.length && <tr><td className="px-2 py-3 text-[var(--muted)]" colSpan={6}>No games in this range</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export default InsightsPage;
