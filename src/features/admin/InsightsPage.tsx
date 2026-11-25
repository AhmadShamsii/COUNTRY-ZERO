import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi } from './adminApi';
import { H1, inputCls, Stat } from './common';

interface ModeStats {
  games: number; players: number; repeat_players: number; won: number; lost: number; in_progress: number;
  win_rate: number | null; accuracy: number | null; median_minutes: number | null;
}
interface Day { day: string; new: number; returning: number; games: number; won: number; visitors: number }
export interface Insights {
  tz: string; today: string; from: string; to: string; days: number;
  snapshot: { active_today: number; games_today: number; new_today: number; visitors_today: number };
  players: { total: number; registered: number; guests: number; new: number; returning: number; repeat: number; repeat_rate: number | null; avg_games: number | null; avg_daily_active: number | null };
  retention: { d1: number; d1_eligible: number; d7: number; d7_eligible: number; came_back: number };
  funnel: { visitors: number; accounts: number; played: number; finished: number; won: number; returned: number; registered: number; guest_upgrades: number };
  games: { total: number; finished: number; won: number; lost: number; in_progress: number; abandoned: number; completion_rate: number | null; win_rate: number | null; avg_accuracy: number | null; median_minutes: number | null };
  modes: Record<'world' | 'continent', ModeStats>;
  daily: Day[];
  dropoff: { round: number; unfinished: number; lost: number }[];
  sources: { source: string; visitors: number }[];
  events: Record<string, number>;
  loyalty: { bucket: string; players: number }[];
  hours: { hour: number; games: number }[];
  top_players: { display_name: string; user_ref: string; guest: boolean; games: number; days_played: number; wins: number; losses: number; accuracy: number | null; last_played: string; first_played: string }[];
  challenges: { mode: string; continent: string | null; day: string | null; slot: number | null; games: number; players: number; finished: number; wins: number; win_rate: number | null; accuracy: number | null }[];
}

const CONTINENT: Record<string, string> = { europe: 'Europe', africa: 'Africa', americas: 'Americas', asia_oceania: 'Asia & Oceania' };
const EVENTS: [string, string][] = [
  ['landing_viewed', 'Home page views'], ['challenge_started', 'Games started'], ['how_to_play_opened', 'How to play opened'],
  ['result_shared', 'Results shared'], ['signin_prompt_shown', 'Sign-in prompt shown'], ['signin_prompt_later', 'Sign-in prompt skipped'],
  ['registration_completed', 'Sign-ups completed'], ['guest_claimed', 'Guests who signed up'], ['archive_opened', 'Archive opened'], ['feedback_submitted', 'Feedback sent'],
];
const COLORS = { won: 'var(--teal)', notWon: '#e4572e', new: 'var(--gold)', returning: '#5b7cfa', neutral: 'var(--primary)' };
const pct = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n * 1000) / 10}%`);
const ratio = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '—');
const mins = (n: number | null) => (n == null ? '—' : `${n} min`);
const shortDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const PRESETS: [string, () => [string, string]][] = [
  ['Today', () => [daysAgo(0), daysAgo(0)]], ['Yesterday', () => [daysAgo(1), daysAgo(1)]], ['Last 7 days', () => [daysAgo(6), daysAgo(0)]],
  ['Last 30 days', () => [daysAgo(29), daysAgo(0)]], ['Last 90 days', () => [daysAgo(89), daysAgo(0)]], ['Last 365 days', () => [daysAgo(364), daysAgo(0)]],
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--muted)]">{title}</h2>
      {children}
    </section>
  );
}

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

function RangeFilter({ from, to, onChange }: { from: string; to: string; onChange: (f: string, t: string) => void }) {
  const active = PRESETS.find(([, r]) => { const [f, t] = r(); return f === from && t === to; })?.[0];
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="insights-range">
      <div className="flex flex-wrap gap-1 rounded-xl bg-[var(--panel-solid)] p-1 ring-1 ring-fg/10">
        {PRESETS.map(([label, r]) => (
          <button key={label} type="button" onClick={() => onChange(...r())}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${active === label ? 'bg-[var(--panel-solid)] text-[var(--text)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--text)]'}`}>
            {label}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-1 text-xs text-[var(--muted)]">From
        <input type="date" className={inputCls} value={from} max={to} onChange={(e) => e.target.value && onChange(e.target.value, to)} />
      </label>
      <label className="flex items-center gap-1 text-xs text-[var(--muted)]">To
        <input type="date" className={inputCls} value={to} min={from} max={daysAgo(0)} onChange={(e) => e.target.value && onChange(from, e.target.value)} />
      </label>
    </div>
  );
}

function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const top = Math.max(1, steps[0]?.value ?? 1);
  return (
    <ol className="space-y-2 text-sm">
      {steps.map((s, i) => (
        <li key={s.label} className="grid grid-cols-[150px_1fr_90px] items-center gap-2">
          <span className="truncate">{s.label}</span>
          <span className="h-3 rounded-full bg-[var(--primary)]" style={{ width: `${Math.max((s.value / top) * 100, 2)}%` }} aria-hidden />
          <span className="text-end tabular-nums">{s.value}<span className="ms-1 text-xs text-[var(--muted)]">{i ? ratio(s.value, steps[i - 1].value) : ''}</span></span>
        </li>
      ))}
    </ol>
  );
}

export function InsightsPage() {
  const [[from, to], setRange] = useState<[string, string]>(() => PRESETS[3][1]());
  const q = useQuery({ queryKey: ['admin', 'insights-range', from, to, tz], queryFn: () => adminApi.insightsRange(from, to, tz), staleTime: 60_000, placeholderData: (prev) => prev });
  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const { players: p, games: g, retention: r, funnel: f, snapshot: s } = d;
  const range = d.from === d.to ? shortDay(d.from) : `${shortDay(d.from)} – ${shortDay(d.to)}`;
  return (
    <div className={`space-y-6 ${q.isFetching ? 'opacity-70' : ''}`} data-testid="admin-insights">
      <H1>Dashboard</H1>
      <Section title="Right now (today)">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Visitors today" value={s.visitors_today} />
          <Stat label="Active players today" value={s.active_today} />
          <Stat label="New players today" value={s.new_today} />
          <Stat label="Games today" value={s.games_today} />
        </div>
      </Section>

      <div className="rounded-xl bg-[var(--chip)] p-3 ring-1 ring-fg/10">
        <RangeFilter from={from} to={to} onChange={(a, b) => setRange([a, b])} />
        <p className="mt-1 text-xs text-[var(--muted)]">Everything below shows <b>{range}</b> ({d.days} {d.days === 1 ? 'day' : 'days'}, {d.tz}). Admin accounts are left out. A player is anyone who played at least one game; guests have no login, so one person on two browsers counts twice.</p>
      </div>

      <Section title="Players">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Players" value={p.total} />
          <Stat label="New / returning" value={`${p.new} / ${p.returning}`} />
          <Stat label="Registered / guest" value={`${p.registered} / ${p.guests}`} />
          <Stat label="Average daily active" value={p.avg_daily_active ?? '—'} />
          <Stat label="Played on 2+ days" value={`${p.repeat} (${pct(p.repeat_rate)})`} />
          <Stat label="Games per player" value={p.avg_games ?? '—'} />
        </div>
      </Section>

      <Section title="Launch health">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h3 className="mb-1 font-bold">From visit to loyal player</h3>
            <p className="mb-3 text-xs text-[var(--muted)]">Visitors are unique browsers that opened the home page. The other steps follow the accounts created in this range.</p>
            <Funnel steps={[
              { label: 'Visited the site', value: f.visitors }, { label: 'Got an account', value: f.accounts }, { label: 'Started a game', value: f.played },
              { label: 'Finished a game', value: f.finished }, { label: 'Won a game', value: f.won }, { label: 'Came back another day', value: f.returned },
            ]} />
          </Card>
          <Card>
            <h3 className="mb-3 font-bold">Do new players come back?</h3>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Day-1 retention" value={r.d1_eligible ? `${ratio(r.d1, r.d1_eligible)}` : '—'} />
              <Stat label="Day-7 retention" value={r.d7_eligible ? `${ratio(r.d7, r.d7_eligible)}` : '—'} />
              <Stat label="Ever came back" value={`${r.came_back} of ${p.new}`} />
              <Stat label="Registered accounts" value={`${f.registered} of ${f.accounts}`} />
            </div>
            <p className="mt-3 text-xs text-[var(--muted)]">Day-1 counts new players who played again the next day ({r.d1} of {r.d1_eligible}). Day-7 counts those who played again within 7 days ({r.d7} of {r.d7_eligible}). Players who started too recently aren't counted yet.</p>
          </Card>
        </div>
      </Section>

      <Section title="Games">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Games" value={g.total} />
          <Stat label="Finished" value={`${g.finished} (${pct(g.completion_rate)})`} />
          <Stat label="Won / lost" value={`${g.won} / ${g.lost}`} />
          <Stat label="Abandoned (1h+ unfinished)" value={g.abandoned} />
          <Stat label="Win rate" value={pct(g.win_rate)} />
          <Stat label="Average accuracy" value={pct(g.avg_accuracy)} />
          <Stat label="Typical game length" value={mins(g.median_minutes)} />
        </div>
      </Section>

      <Section title="By mode">
        <div className="grid gap-4 md:grid-cols-2">
          {([['world', 'World (daily)'], ['continent', 'Continents']] as const).map(([k, label]) => {
            const m = d.modes[k];
            return (
              <Card key={k}>
                <h3 className="mb-3 font-bold">{label}</h3>
                <div className="grid grid-cols-2 gap-3">
                  <Stat label="Games" value={m.games} />
                  <Stat label="Players" value={m.players} />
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
      </Section>

      <Section title="Trends">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h3 className="mb-2 font-bold">Players per day: new and returning</h3>
            <BarChart label="Players per day, new and returning" parts={[{ name: 'New', color: COLORS.new }, { name: 'Returning', color: COLORS.returning }]}
              rows={d.daily.map((x) => ({ key: x.day, tick: shortDay(x.day), values: [x.new, x.returning], tip: `${shortDay(x.day)}: ${x.new} new, ${x.returning} returning` }))} />
          </Card>
          <Card>
            <h3 className="mb-2 font-bold">Games per day</h3>
            <BarChart label="Games per day, won and not won" parts={[{ name: 'Won', color: COLORS.won }, { name: 'Not won', color: COLORS.notWon }]}
              rows={d.daily.map((x) => ({ key: x.day, tick: shortDay(x.day), values: [x.won, x.games - x.won], tip: `${shortDay(x.day)}: ${x.games} games, ${x.won} won` }))} />
          </Card>
          <Card>
            <h3 className="mb-2 font-bold">Site visitors per day</h3>
            <BarChart label="Site visitors per day" parts={[{ name: 'Visitors', color: COLORS.neutral }]}
              rows={d.daily.map((x) => ({ key: x.day, tick: shortDay(x.day), values: [x.visitors], tip: `${shortDay(x.day)}: ${x.visitors} visitors` }))} />
          </Card>
          <Card>
            <h3 className="mb-2 font-bold">Games by hour of day</h3>
            <BarChart label="Games by hour of day" parts={[{ name: 'Games', color: COLORS.neutral }]}
              rows={d.hours.map((h) => ({ key: String(h.hour), tick: `${h.hour}h`, values: [h.games], tip: `${String(h.hour).padStart(2, '0')}:00–${String(h.hour).padStart(2, '0')}:59: ${h.games} games` }))} />
          </Card>
        </div>
      </Section>

      <Section title="Where players drop off and where they come from">
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <h3 className="mb-1 font-bold">Round where games ended without a win</h3>
            <p className="mb-3 text-xs text-[var(--muted)]">Abandoned (left 1h+ unfinished) and lost games, by the round they stopped on.</p>
            <BarChart label="Abandoned and lost games by round" height={110} parts={[{ name: 'Abandoned', color: COLORS.new }, { name: 'Lost', color: COLORS.notWon }]}
              rows={d.dropoff.map((x) => ({ key: String(x.round), tick: `R${x.round}`, values: [x.unfinished, x.lost], tip: `Round ${x.round}: ${x.unfinished} abandoned, ${x.lost} lost` }))} />
          </Card>
          <Card>
            <h3 className="mb-1 font-bold">Traffic sources</h3>
            <p className="mb-3 text-xs text-[var(--muted)]">From ?utm_source= or ?ref= links, else the site that sent them. Tracked from today on.</p>
            <HBars rows={d.sources.map((x) => ({ label: x.source, value: x.visitors }))} />
          </Card>
          <Card>
            <h3 className="mb-3 font-bold">How many days players played</h3>
            <HBars rows={d.loyalty.map((l) => ({ label: l.bucket, value: l.players }))} />
          </Card>
        </div>
        <Card className="mt-4">
          <h3 className="mb-3 font-bold">Key actions</h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {EVENTS.map(([k, label]) => <Stat key={k} label={label} value={d.events[k] ?? 0} />)}
          </div>
        </Card>
      </Section>

      <Card className="overflow-x-auto">
        <h2 className="mb-3 font-bold">Most active players</h2>
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="border-b border-fg/10"><th className={th}>Player</th><th className={th}>Games</th><th className={th}>Days played</th><th className={th}>Won / lost</th><th className={th}>Accuracy</th><th className={th}>First played</th><th className={th}>Last played</th></tr></thead>
          <tbody>
            {d.top_players.map((t) => (
              <tr key={t.user_ref} className="border-b border-fg/5">
                <td className="px-2 py-1.5">{t.display_name} <span className="text-xs text-[var(--muted)]">{t.user_ref}</span>{t.guest && <Badge className="ms-1">guest</Badge>}</td>
                <td className={td}>{t.games}</td><td className={td}>{t.days_played}</td><td className={td}>{t.wins} / {t.losses}</td>
                <td className={td}>{pct(t.accuracy)}</td><td className={td}>{shortDay(t.first_played)}</td><td className={td}>{new Date(t.last_played).toLocaleString()}</td>
              </tr>
            ))}
            {!d.top_players.length && <tr><td className="px-2 py-3 text-[var(--muted)]" colSpan={7}>No games in this range</td></tr>}
          </tbody>
        </table>
      </Card>

      <Card className="overflow-x-auto">
        <h2 className="mb-3 font-bold">Challenges played</h2>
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
