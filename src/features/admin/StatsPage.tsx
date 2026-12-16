import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Badge, Card, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import { COUNTRIES, countryName } from '@/features/countries/registry';

const ATLAS_TOTAL = COUNTRIES.length;
import { adminApi, type AtlasStats, type DailyStats, type PlayerDetail, type PlayerReminder, type Retention, type RetentionRow } from './adminApi';
import { inputCls } from './common';
import { GrowthReportPanel } from './GrowthReport';

/* ------------------------------------------------------------------ helpers */
const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const LAUNCH = '2026-11-18';
const PRESETS: [string, () => [string, string]][] = [
  ['Today', () => [daysAgo(0), daysAgo(0)]], ['Yesterday', () => [daysAgo(1), daysAgo(1)]], ['7 days', () => [daysAgo(6), daysAgo(0)]],
  ['30 days', () => [daysAgo(29), daysAgo(0)]], ['90 days', () => [daysAgo(89), daysAgo(0)]], ['All time', () => [LAUNCH, daysAgo(0)]],
];
const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString());
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
export function dur(sec: number | null | undefined) {
  if (sec == null) return '—';
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
const shortDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const when = (t: string | null | undefined) => (t ? new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const ago = (t: string | null | undefined) => {
  if (!t) return '—';
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};
const country = (c: string | null | undefined) => (c && c !== '—' ? countryName(c, 'en') : 'Not set');
const MODE: Record<string, string> = {
  daily: 'Daily puzzle', continent: 'Continent', world: 'World',
  daily_world: 'Daily World (Sunday)', daily_continent: 'Daily Continents', archive: 'Archive (practice)',
  old_daily: 'Old daily format', old_continent: 'Old Continents (unlimited)', old_world: 'Old World', old_share: 'Old shared links',
};
/** "Email + browser", "Email", "Browser (2)" or "Off". */
function reminderText(r: PlayerReminder | undefined) {
  if (!r?.on) return 'Off';
  const parts = [r.email ? 'Email' : null, r.push ? `Browser${r.push > 1 ? ` (${r.push})` : ''}` : null].filter(Boolean);
  return parts.length ? parts.join(' + ') : 'On (no channel yet)';
}
function ReminderBadge({ r }: { r: PlayerReminder | undefined }) {
  return <Badge tone={r?.on ? 'good' : 'neutral'}>{reminderText(r)}</Badge>;
}
function placeText(d: DailyStats['days'][number]['due']) {
  if (d.mode === 'world') return 'World';
  const c = d.continent ? CONTINENT[d.continent] ?? d.continent : 'Continent';
  return d.mystery ? `${c} (mystery)` : c;
}
/** Old formats left out of the Game modes panel (Ahmad 2026-12-16). */
const HIDDEN_MODES = new Set(['old_daily', 'old_continent']);
const CONTINENT: Record<string, string> = { asia: 'Asia', europe: 'Europe', africa: 'Africa', americas_oceania: 'Americas & Oceania' };
const SOURCE: Record<string, string> = { direct: 'Direct / unknown', share: 'Shared result links' };
const C1 = 'var(--chart-1)', C2 = 'var(--chart-2)', C3 = 'var(--chart-3)';

/* ------------------------------------------------------------------ chart pieces */
type Series = { key: string; label: string; color: string };

function Legend({ series, hidden, toggle }: { series: Series[]; hidden?: Set<string>; toggle?: (k: string) => void }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      {series.map((s) => (
        <button key={s.key} type="button" onClick={() => toggle?.(s.key)} disabled={!toggle}
          className={clsx('flex items-center gap-1.5 rounded-full px-2 py-0.5 ring-1 ring-fg/10', hidden?.has(s.key) && 'opacity-40')}
          aria-pressed={!hidden?.has(s.key)}>
          <i className="inline-block size-2.5 rounded-full" style={{ background: s.color }} />{s.label}
        </button>
      ))}
    </div>
  );
}

function niceMax(v: number) {
  if (v <= 4) return Math.max(1, Math.ceil(v));
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? v;
}

/**
 * Daily chart: lines (or stacked bars) with a y-axis, a hover crosshair and a tooltip listing every series.
 * Click a legend entry to hide or show a line.
 */
function DailyChart({ rows, series, stacked, label, height = 200 }: {
  rows: Record<string, number | string | null>[]; series: Series[]; stacked?: boolean; label: string; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = series.filter((s) => !hidden.has(s.key));
  const val = (r: Record<string, number | string | null>, k: string) => Number(r[k] ?? 0);
  const peak = Math.max(0, ...rows.map((r) => (stacked ? shown.reduce((a, s) => a + val(r, s.key), 0) : Math.max(0, ...shown.map((s) => val(r, s.key))))));
  const max = niceMax(peak);
  const H = height, L = 34, B = 22, T = 8;
  const pw = W - L - 6, ph = H - B - T;
  const n = Math.max(rows.length, 1);
  const x = (i: number) => L + (n === 1 ? pw / 2 : stacked ? (i + 0.5) * (pw / n) : (i / (n - 1)) * pw);
  const y = (v: number) => T + ph - (v / max) * ph;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(n / Math.max(2, Math.floor(W / 80)));
  const bw = Math.max(2, Math.min(28, pw / n - 3));
  const toggle = (k: string) => setHidden((h) => { const c = new Set(h); if (c.has(k)) c.delete(k); else c.add(k); return c; });
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = stacked ? Math.floor((px - L) / (pw / n)) : Math.round(((px - L) / pw) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const hr = hover != null ? rows[hover] : null;
  return (
    <div className="space-y-2">
      <Legend series={series} hidden={hidden} toggle={toggle} />
      <div className="relative" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="w-full touch-none select-none" role="img" aria-label={label}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - 6} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={t ? 0.08 : 0.2} />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{Number.isInteger(t) ? t : t.toFixed(1)}</text>
            </g>
          ))}
          {rows.map((r, i) => ((i % every === 0 && n - 1 - i >= Math.ceil(every * 0.7)) || i === n - 1) && (
            <text key={String(r.day)} x={x(i)} y={H - 6} textAnchor={i === n - 1 && n > 1 ? 'end' : i === 0 && !stacked ? 'start' : 'middle'} fontSize="11" fill="var(--muted)">{shortDay(String(r.day))}</text>
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ph} stroke="currentColor" strokeOpacity="0.25" />}
          {stacked
            ? rows.map((r, i) => {
                let base = 0;
                return (
                  <g key={i}>
                    {shown.map((s) => {
                      const v = val(r, s.key);
                      if (!v) return null;
                      const y0 = y(base), y1 = y(base + v);
                      base += v;
                      return <rect key={s.key} x={x(i) - bw / 2} y={y1} width={bw} height={Math.max(0, y0 - y1 - 1.5)} rx="2" fill={s.color} opacity={hover == null || hover === i ? 1 : 0.55} />;
                    })}
                  </g>
                );
              })
            : shown.map((s) => (
                <g key={s.key}>
                  <polyline fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
                    points={rows.map((r, i) => `${x(i)},${y(val(r, s.key))}`).join(' ')} />
                  {(n <= 31 || hover != null) && rows.map((r, i) => (n <= 31 || i === hover) && (
                    <circle key={i} cx={x(i)} cy={y(val(r, s.key))} r={i === hover ? 4.5 : 2.5} fill={s.color} stroke="var(--panel-solid)" strokeWidth="1.5" />
                  ))}
                </g>
              ))}
        </svg>
        {hr && (
          <div className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-lg bg-[var(--panel-solid)] px-3 py-2 text-xs shadow-lg ring-1 ring-fg/15"
            style={{ left: `${(x(hover!) / W) * 100}%`, transform: `translateX(${hover! > n / 2 ? '-105%' : '5%'})` }}>
            <p className="mb-1 font-bold">{shortDay(String(hr.day))}</p>
            {shown.map((s) => (
              <p key={s.key} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5"><i className="inline-block size-2 rounded-full" style={{ background: s.color }} />{s.label}</span>
                <b className="tabular-nums">{num(val(hr, s.key))}</b>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Ranked horizontal bars with the value printed beside each bar. */
function HBars({ rows, color = C1, unit = '' }: { rows: { label: string; value: number; hint?: string }[]; color?: string; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-[var(--muted)]">No data in this range yet.</p>;
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(90px,140px)_1fr_auto] items-center gap-2" title={r.hint ?? `${r.label}: ${r.value}${unit}`}>
          <span className="truncate">{r.label}</span>
          <span className="h-2.5 rounded-full bg-fg/5"><span className="block h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color, minWidth: r.value ? 4 : 0 }} /></span>
          <span className="min-w-10 text-end tabular-nums">{num(r.value)}{unit}</span>
        </li>
      ))}
    </ul>
  );
}

/** Green dot for players active in the last 2 minutes; an empty ring otherwise (keeps names aligned). */
function OnlineDot({ on }: { on: boolean }) {
  return (
    <span className={clsx('inline-block size-2.5 shrink-0 rounded-full', on ? 'bg-[#16a34a] shadow-[0_0_0_3px_rgba(22,163,74,0.2)]' : 'ring-1 ring-fg/20')}
      title={on ? 'Online now' : 'Offline'} role="img" aria-label={on ? 'Online now' : 'Offline'} data-online={on} />
  );
}

function Kpi({ label, value, sub, help }: { label: string; value: ReactNode; sub?: ReactNode; help?: string }) {
  return (
    <div className="rounded-xl border border-fg/10 bg-[var(--chip)] p-4" title={help}>
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-1 cz-num text-2xl">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-[var(--muted)]">{sub}</p>}
    </div>
  );
}

function Panel({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <h3 className="font-bold">{title}</h3>
      {note && <p className="mb-3 mt-0.5 text-xs text-[var(--muted)]">{note}</p>}
      {!note && <div className="mb-3" />}
      {children}
    </Card>
  );
}

/* ------------------------------------------------------------------ page */
const PAGE = 10;
const EMPTY_DAYS: DailyStats['days'] = [];
const EMPTY_SOURCES: { source: string; visitors: number; players: number; games: number }[] = [];
/** Previous / Next pager under a table (every dashboard table shows 10 rows at a time). */
function Pager({ page, total, size = PAGE, onPage, testId }: { page: number; total: number; size?: number; onPage: (p: number) => void; testId?: string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-2 text-sm" data-testid={testId}>
      <span className="text-[var(--muted)]">{page * size + 1}–{Math.min(total, page * size + size)} of {total}</span>
      <div className="flex items-center gap-2">
        <button type="button" className="rounded-lg px-3 py-1 font-semibold ring-1 ring-fg/10 disabled:opacity-40" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button>
        <span className="tabular-nums">Page {page + 1} of {pages}</span>
        <button type="button" className="rounded-lg px-3 py-1 font-semibold ring-1 ring-fg/10 disabled:opacity-40" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}
/** Client-side paging for small tables; back to page 1 when the number of rows changes. */
function usePaged<T>(rows: T[], size = PAGE) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [rows.length]);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const pg = Math.min(page, pages - 1);
  return { page: pg, setPage, shown: rows.slice(pg * size, pg * size + size), total: rows.length };
}

const rate = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
/** New players, first-game result and return rates (migration 091). */
function RetentionPanel({ r }: { r: Retention }) {
  const t: RetentionRow = r.total ?? { n: 0, won: 0, lost: 0, quit: 0, d1_n: 0, d1: 0, d7_n: 0, d7: 0 };
  const rr = r.registered_return;
  const src = usePaged(r.by_source);
  return (
    <Panel title="New players: first game and coming back"
      note="Players whose first game ever was in this range. D1 = played again the next day. D7 = played again within 7 days. A player only counts toward D1 or D7 once that many days have passed, so recent days show fewer.">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="retention-kpis">
        <Kpi label="New players" value={num(t.n)} />
        <Kpi label="Won first game" value={rate(t.won, t.n)} sub={`${num(t.won)} players`} />
        <Kpi label="Lost first game" value={rate(t.lost, t.n)} sub={`${num(t.lost)} players`} />
        <Kpi label="Quit first game" value={rate(t.quit, t.n)} sub={`${num(t.quit)} left it unfinished`} help="Started their first game and never finished it." />
        <Kpi label="D1 return" value={rate(t.d1, t.d1_n)} sub={`${num(t.d1)} of ${num(t.d1_n)}`} help="Played again the day after their first game." />
        <Kpi label="D7 return" value={rate(t.d7, t.d7_n)} sub={`${num(t.d7)} of ${num(t.d7_n)}`} help="Played again within 7 days of their first game." />
      </div>
      <p className="mt-2 text-xs text-[var(--muted)]">
        D7 by account: registered {rate(rr.registered_d7, rr.registered)} ({num(rr.registered_d7)} of {num(rr.registered)}) · guests {rate(rr.guests_d7, rr.guests)} ({num(rr.guests_d7)} of {num(rr.guests)}).
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm" data-testid="retention-sources">
          <thead className="text-xs text-[var(--muted)]">
            <tr>{['Source', 'New players', 'Won first', 'Quit first', 'D1', 'D7'].map((h, i) => <th key={h} className={clsx('px-2 py-1 font-semibold', i ? 'text-end' : 'text-start')}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {src.shown.map((x) => (
              <tr key={x.src} className="border-t border-fg/5">
                <td className="px-2 py-1.5">{SOURCE[x.src] ?? x.src}</td>
                <td className="px-2 text-end tabular-nums">{num(x.n)}</td>
                <td className="px-2 text-end tabular-nums">{rate(x.won, x.n)}</td>
                <td className="px-2 text-end tabular-nums">{rate(x.quit, x.n)}</td>
                <td className="px-2 text-end tabular-nums">{rate(x.d1, x.d1_n)} <span className="text-xs text-[var(--muted)]">({x.d1}/{x.d1_n})</span></td>
                <td className="px-2 text-end tabular-nums">{rate(x.d7, x.d7_n)} <span className="text-xs text-[var(--muted)]">({x.d7}/{x.d7_n})</span></td>
              </tr>
            ))}
            {!src.total && <tr><td colSpan={6} className="px-2 py-4 text-[var(--muted)]">No new players in this range.</td></tr>}
          </tbody>
        </table>
        <Pager page={src.page} total={src.total} onPage={src.setPage} />
      </div>
      {r.shares.length > 0 && (
        <p className="mt-3 text-xs text-[var(--muted)]">
          Shares by method: {r.shares.map((m) => `${SHARE_METHOD[m.method] ?? m.method} ${m.shares}`).join(' · ')}. (A phone's share sheet does not tell us which app was picked.)
        </p>
      )}
    </Panel>
  );
}
const SHARE_METHOD: Record<string, string> = { native: 'Phone share sheet', clipboard: 'Copied link', image: 'Picture', unknown: 'Unknown' };

export default function StatsPage() {
  const [range, setRange] = useState<[string, string]>(PRESETS[3][1]());
  const [preset, setPreset] = useState('30 days');
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'registered' | 'guest'>('all');
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ['admin', 'live-stats', range[0], range[1]],
    queryFn: () => adminApi.liveStats(range[0], range[1], tz),
    refetchInterval: 30_000,
  });
  const dq = useQuery({
    queryKey: ['admin', 'daily-stats', range[0], range[1]],
    queryFn: () => adminApi.dailyStats(range[0], range[1], tz),
    refetchInterval: 60_000,
  });
  const rq = useQuery({
    queryKey: ['admin', 'retention', range[0], range[1]],
    queryFn: () => adminApi.retention(range[0], range[1], tz),
    refetchInterval: 120_000,
  });
  // Recent players come one page at a time from the server, so the first load stays small.
  const pq = useQuery({
    queryKey: ['admin', 'recent-players', range[0], range[1], filter, page],
    queryFn: () => adminApi.recentPlayers(range[0], range[1], tz, filter, page * PAGE, PAGE),
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
  });
  const aq = useQuery({
    queryKey: ['admin', 'atlas-stats', range[0], range[1]],
    queryFn: () => adminApi.atlasStats(range[0], range[1], tz),
    refetchInterval: 120_000,
  });
  const ds = dq.data;
  const atlas = aq.data;
  const s = q.data;
  const shown = pq.data?.rows ?? [];
  const playerTotal = pq.data?.total ?? 0;
  const days = usePaged(ds?.days ?? EMPTY_DAYS);
  const sources = usePaged(s?.sources ?? EMPTY_SOURCES);

  const head = (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-xl bg-[var(--chip)] p-1 ring-1 ring-fg/10">
        {PRESETS.map(([label, get]) => (
          <button key={label} type="button" onClick={() => { setRange(get()); setPreset(label); setPage(0); }}
            className={clsx('rounded-lg px-3 py-1.5 text-sm font-semibold', preset === label ? 'bg-[var(--panel-solid)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--text)]')}>
            {label}
          </button>
        ))}
      </div>
      <input type="date" className={inputCls.replace('w-full', 'w-40')} value={range[0]} max={range[1]} aria-label="From"
        onChange={(e) => { if (e.target.value) { setRange([e.target.value, range[1]]); setPreset(''); setPage(0); } }} />
      <input type="date" className={inputCls.replace('w-full', 'w-40')} value={range[1]} min={range[0]} aria-label="To"
        onChange={(e) => { if (e.target.value) { setRange([range[0], e.target.value]); setPreset(''); setPage(0); } }} />
      <span className="text-xs text-[var(--muted)]">{q.isFetching ? 'Updating…' : `Live · refreshes every 30 s · ${tz}`}</span>
    </div>
  );
  if (q.isLoading) return <>{head}<PageSpinner /></>;
  if (q.error || !s) return <>{head}<ErrorBox error={q.error} onRetry={() => q.refetch()} /></>;
  const k = s.kpis;
  const ex = s.all_time.excluded;

  return (
    <div className="space-y-5" data-testid="admin-stats">
      {head}

      <p className="rounded-xl bg-[var(--chip)] px-4 py-3 text-xs leading-relaxed text-[var(--muted)] ring-1 ring-fg/10">
        <b className="text-[var(--text)]">How players are counted.</b> A <b>player</b> is anyone who started at least one game.{' '}
        <b>Registered</b> players signed up; <b>guests</b> played without an account. A <b>visitor</b> is one browser that opened the site.
        Left out everywhere: {num(ex.automated ?? 0)} automated test and bot browsers, {num(ex.admin ?? 0)} admin and {num(ex.test ?? 0)} test account.
        All time so far: <b className="text-[var(--text)]">{num(s.all_time.players)} players</b> ({num(s.all_time.registered_players)} registered, {num(s.all_time.guest_players)} guests)
        and {num(s.all_time.registered)} registered accounts.
      </p>

      <GrowthReportPanel tz={tz} sourceLabel={(x) => SOURCE[x] ?? x} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="active-players">
        <Kpi label="Online now" value={<span className="inline-flex items-center gap-2"><OnlineDot on={s.live.online_players > 0} />{num(s.live.online_players)} players</span>}
          sub={`${num(s.live.online_visitors)} people on the site`} help="Players with any activity in the last 2 minutes (the site checks in every 30 seconds)." />
        <Kpi label="Active players today" value={num(s.live.active_today)} help="Players who started a game today (your time zone)." />
        <Kpi label="Active players, last 7 days" value={num(s.live.active_7d)} help="Players who started a game in the last 7 days." />
        <Kpi label="Active players, last 30 days" value={num(s.live.active_30d)} help="Players who started a game in the last 30 days." />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Visitors" value={num(k.visitors)} sub={`${num(k.new_visitors)} first-time`} help="Browsers that opened the site in this range." />
        <Kpi label="Players" value={num(k.players)} sub={`${num(k.registered_players)} registered · ${num(k.guest_players)} guests`} help="People who started at least one game in this range." />
        <Kpi label="New players" value={num(k.new_players)} sub={`${num(k.new_registered)} registered · ${num(k.new_guests)} guests`} help="People whose first ever game was in this range." />
        <Kpi label="Visitor → player" value={pct(k.players, k.visitors)} sub={`${num(k.signups)} sign-ups`} help="Share of visitors who started a game." />
        <Kpi label="Returning players" value={num(k.returning_players)} sub={pct(k.returning_players, k.players) + ' of players'} help="Played on 2 or more different days in this range." />
        <Kpi label="Games played" value={num(k.games)} sub={`${num(k.finished)} finished · ${num(k.won)} won`} />
        <Kpi label="Games per player" value={k.games_per_player ?? '—'} help="Average games started per player in this range." />
        <Kpi label="Avg time on site" value={dur(k.avg_session_sec)} sub={k.sessions_tracked ? `median ${dur(k.median_session_sec)} · ${num(k.sessions_tracked)} visits` : 'Tracking started today'}
          help="Visible time per visit, measured from 29 Nov 2026. Visits under 15 seconds are not counted." />
        <Kpi label="Avg game length" value={dur(k.avg_game_sec)} help="Start to finish of finished games." />
        <Kpi label="Shares" value={num(k.shares)} sub={`shared links opened ${num(k.link_opens)}×`} />
      </div>

      {rq.data ? <RetentionPanel r={rq.data} /> : rq.error ? <ErrorBox error={rq.error} onRetry={() => rq.refetch()} /> : null}

      {ds && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="reminder-kpis">
          <Kpi label="Daily reminders on" value={num(ds.reminders.on)} sub={`${num(ds.reminders.browsers)} browsers signed up`}
            help="Players with the daily reminder turned on (11 AM their time, only if they haven't played yet). Not limited to the date range." />
          <Kpi label="Email only" value={num(ds.reminders.email_only)} help="Reminder on, sent by email only." />
          <Kpi label="Browser only" value={num(ds.reminders.push_only)} help="Reminder on, browser notifications only (usually guests)." />
          <Kpi label="Email + browser" value={num(ds.reminders.both)} help="Reminder on with both an email and browser notifications." />
        </div>
      )}

      {ds && (
        <Panel title="Daily puzzles" note="One puzzle a day: Mon Europe, Tue Africa, Wed Asia, Thu Americas & Oceania, Fri/Sat mystery continent, Sun World. Archive replays are not counted here. Accuracy = correct picks out of all picks and misses in finished games.">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="daily-puzzles">
              <thead className="text-xs text-[var(--muted)]">
                <tr>{['Puzzle', 'Day', 'Challenge', 'Players', 'Finished', 'Won', 'Win rate', 'Accuracy'].map((h) => <th key={h} className="px-2 py-1 text-start font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody>
                {days.shown.map((d) => (
                  <tr key={d.date} className="border-t border-fg/5">
                    <td className="px-2 py-1.5 font-semibold tabular-nums">{d.puzzle_no ? `#${d.puzzle_no}` : '—'}</td>
                    <td className="px-2">{new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                    <td className="px-2">{placeText(d.due)}</td>
                    <td className="px-2 tabular-nums">{num(d.players)}</td>
                    <td className="px-2 tabular-nums">{num(d.finished)}</td>
                    <td className="px-2 tabular-nums">{num(d.won)}</td>
                    <td className="px-2 tabular-nums">{pct(d.won, d.finished)}</td>
                    <td className="px-2 tabular-nums">{d.accuracy == null ? '—' : `${d.accuracy}%`}</td>
                  </tr>
                ))}
                {!ds.days.length && <tr><td colSpan={8} className="px-2 py-4 text-[var(--muted)]">No daily puzzles played in this range.</td></tr>}
              </tbody>
            </table>
            <Pager page={days.page} total={days.total} onPage={days.setPage} testId="daily-puzzles-pager" />
          </div>
        </Panel>
      )}

      <Panel title="Visitors and players per day" note="Hover or tap a day for exact numbers. Click a legend item to hide it.">
        <DailyChart label="Visitors and players per day" rows={s.daily}
          series={[{ key: 'visitors', label: 'Visitors', color: C1 }, { key: 'active_players', label: 'Players', color: C2 }, { key: 'new_guests', label: 'New guests', color: C3 }]} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="New players per day" note="First game ever, split by account type.">
          <DailyChart stacked label="New players per day" rows={s.daily} height={180}
            series={[{ key: 'new_registered', label: 'Registered', color: C2 }, { key: 'new_guests', label: 'Guests', color: C3 }]} />
        </Panel>
        <Panel title="Games played per day">
          <DailyChart stacked label="Games per day" rows={s.daily} height={180} series={[{ key: 'games', label: 'Games', color: C1 }]} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Games per player" note="How many games each player started in this range.">
          <HBars rows={s.games_per_player.map((b) => ({ label: `${b.bucket} game${b.bucket === '1' ? '' : 's'}`, value: b.players }))} color={C2} />
        </Panel>
        <Panel title="Time on site per visit" note="From the 29 Nov 2026 update onwards.">
          <HBars rows={s.session_lengths.map((b) => ({ label: b.bucket, value: b.sessions }))} color={C1} />
        </Panel>
        <Panel title="Game modes" note="Games per mode: daily puzzles and archive replays (practice). Learn about countries counts visits, not games.">
          <HBars rows={[
            ...(ds?.modes ?? s.modes).filter((m) => !HIDDEN_MODES.has(m.mode))
              .map((m) => ({ label: MODE[m.mode] ?? m.mode, value: m.games, hint: `${m.players} players · ${m.won} won of ${m.finished} finished` })),
            ...(atlas ? [{ label: 'Learn about countries', value: atlas.visits, hint: `${atlas.visitors} visitors · avg visit ${dur(atlas.avg_visit_sec)}` }] : []),
          ]} color={C3} />
        </Panel>
      </div>

      {atlas && <AtlasPanel a={atlas} />}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="Where visitors come from" note="First known source per browser: ?utm_source or ?ref in the link, else the site that linked to Kliminate.">
          {s.sources.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-[var(--muted)]"><tr><th className="py-1 text-start font-semibold">Source</th><th className="text-end font-semibold">Visitors</th><th className="text-end font-semibold">Players</th><th className="text-end font-semibold">Games</th><th className="text-end font-semibold">Play rate</th></tr></thead>
                <tbody>
                  {sources.shown.map((r) => (
                    <tr key={r.source} className="border-t border-fg/5">
                      <td className="py-1.5">{SOURCE[r.source] ?? r.source}</td>
                      <td className="text-end tabular-nums">{num(r.visitors)}</td>
                      <td className="text-end tabular-nums">{num(r.players)}</td>
                      <td className="text-end tabular-nums">{num(r.games)}</td>
                      <td className="text-end tabular-nums">{pct(r.players, r.visitors)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager page={sources.page} total={sources.total} onPage={sources.setPage} />
              {s.campaigns.length > 0 && <p className="mt-3 text-xs text-[var(--muted)]">Campaigns: {s.campaigns.map((c) => `${c.campaign} (${c.visitors})`).join(', ')}</p>}
            </div>
          ) : <p className="text-sm text-[var(--muted)]">No visits in this range.</p>}
          <p className="mt-3 text-xs text-[var(--muted)]">Tip: add <code>?utm_source=instagram&amp;utm_campaign=launch</code> to links you post so they show up here by name.</p>
        </Panel>
        <Panel title="Player countries" note="From the country players set on their profile.">
          <HBars rows={s.countries.map((c) => ({ label: country(c.country), value: c.players }))} color={C2} />
        </Panel>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold">Recent players</h3>
            <p className="text-xs text-[var(--muted)]">Active in this range, newest activity first. A green dot means online now. Click a player for all their stats.</p>
          </div>
          <div className="flex gap-1 rounded-xl bg-[var(--chip)] p-1 ring-1 ring-fg/10 text-sm">
            {(['all', 'registered', 'guest'] as const).map((f) => (
              <button key={f} type="button" onClick={() => { setFilter(f); setPage(0); }} className={clsx('rounded-lg px-3 py-1 font-semibold capitalize', filter === f ? 'bg-[var(--panel-solid)] shadow-sm' : 'text-[var(--muted)]')}>
                {f === 'guest' ? 'Guests' : f}
              </button>
            ))}
          </div>
        </div>
        <p className="mb-2 text-sm font-semibold" data-testid="stats-player-total">
          {playerTotal} {filter === 'registered' ? 'registered player' : filter === 'guest' ? 'guest' : 'player'}{playerTotal === 1 ? '' : 's'}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-[var(--muted)]">
              <tr>{['Player', 'Type', 'Country', 'Source', 'Games', 'Won', 'Reminder', 'First seen', 'Last active'].map((h) => <th key={h} className="px-2 py-1 text-start font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.user_id} className="cursor-pointer border-t border-fg/5 hover:bg-fg/5" onClick={() => setOpen(p.user_id)} tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter') setOpen(p.user_id); }} data-testid="stats-player-row">
                  <td className="px-2 py-2 font-semibold"><span className="inline-flex items-center gap-2"><OnlineDot on={p.online} /><span className="underline decoration-fg/20 underline-offset-2">{p.display_name}</span></span></td>
                  <td className="px-2"><Badge tone={p.kind === 'registered' ? 'good' : 'neutral'}>{p.kind}</Badge></td>
                  <td className="px-2">{country(p.country)}</td>
                  <td className="px-2">{SOURCE[p.source ?? 'direct'] ?? p.source}</td>
                  <td className="px-2 tabular-nums">{p.games}</td>
                  <td className="px-2 tabular-nums">{p.won}</td>
                  <td className="px-2"><ReminderBadge r={ds?.players[p.user_id]} /></td>
                  <td className="px-2 text-xs">{when(p.joined_at)}</td>
                  <td className="px-2 text-xs">{ago(p.last_active)}</td>
                </tr>
              ))}
              {pq.isLoading && <tr><td colSpan={9} className="px-2 py-4 text-[var(--muted)]">Loading…</td></tr>}
              {pq.data && !playerTotal && <tr><td colSpan={9} className="px-2 py-4 text-[var(--muted)]">No players in this range.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={page} total={playerTotal} onPage={setPage} testId="stats-player-pager" />
      </Card>

      {open && <PlayerDialog userId={open} reminder={ds?.players[open]} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ learn about countries */
function AtlasPanel({ a }: { a: AtlasStats }) {
  return (
    <Panel title="Learn about countries" note="The atlas at /atlas. Visit = one opening of the page; time counts only while the tab is visible. Tracked from the 16 Dec 2026 update onwards.">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Visitors" value={num(a.visitors)} sub={`${num(a.players)} of them players · ${num(a.returning)} came back`} />
        <Kpi label="Visits" value={num(a.visits)} sub={`${a.visitors ? (a.visits / a.visitors).toFixed(1) : '—'} per visitor`} />
        <Kpi label="Time spent" value={dur(a.total_sec || null)} sub={`avg ${dur(a.avg_visitor_sec)} per visitor`} />
        <Kpi label="Avg visit" value={dur(a.avg_visit_sec)} sub={`median ${dur(a.median_visit_sec)}`} />
        <Kpi label="Places opened" value={num(a.places_opened)} sub={`by ${num(a.explorers)} players`} help="Places opened for the first time by a player in this range." />
        <Kpi label="Avg places per explorer" value={a.avg_places ?? '—'} sub={`all time, of ${ATLAS_TOTAL}`} />
        <Kpi label="Cartographers" value={num(a.cartographers)} sub="opened every place" />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="mb-2 text-sm font-bold">Visit length</h4>
          <HBars rows={a.visit_lengths.map((b) => ({ label: b.bucket, value: b.visits }))} color={C1} />
        </div>
        <div>
          <h4 className="mb-2 text-sm font-bold">Most opened places (top 10)</h4>
          <HBars rows={a.top_places.map((p) => ({ label: countryName(p.id, 'en'), value: p.players, hint: `${p.players} players opened it` }))} color={C2} />
        </div>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ player detail */
function PlayerDialog({ userId, reminder, onClose }: { userId: string; reminder: PlayerReminder | undefined; onClose: () => void }) {
  const q = useQuery({ queryKey: ['admin', 'player-detail', userId], queryFn: () => adminApi.playerDetail(userId) });
  const d = q.data;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={d?.profile?.display_name ?? 'Player'} wide="xl" testId="player-detail">
      {q.isLoading && <PageSpinner />}
      {q.error && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
      {d && <PlayerBody d={d} reminder={reminder} />}
    </Dialog>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <div className="flex justify-between gap-3 border-b border-fg/5 py-1.5 text-sm"><span className="text-[var(--muted)]">{k}</span><span className="text-end font-semibold">{v}</span></div>;
}

function PlayerBody({ d, reminder }: { d: PlayerDetail; reminder: PlayerReminder | undefined }) {
  const games = usePaged(d.games);
  const aq = useQuery({ queryKey: ['admin', 'player-atlas', d.user_id], queryFn: () => adminApi.playerAtlas(d.user_id) });
  const atlas = aq.data;
  const did = [
    ...Object.entries(d.events).filter(([e]) => !e.startsWith('atlas_')).map(([e, v]) => ({ label: e.replace(/_/g, ' '), value: v })),
    ...(atlas?.visits ? [{ label: 'learn about countries', value: atlas.visits, hint: `${atlas.visits} visits · ${dur(atlas.total_sec)} spent` }] : []),
  ].sort((a, b) => b.value - a.value);
  const st = d.stats;
  const p = d.profile;
  const finished = st.won + st.lost;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={d.kind === 'registered' ? 'good' : 'neutral'}>{d.kind}</Badge>
        {d.excluded && <Badge tone="warn">left out of stats: {d.excluded}</Badge>}
        <span className="text-[var(--muted)]">{country(p?.country)} · ref {d.user_id.slice(0, 8)}</span>
        {p?.public_id && d.kind === 'registered' && <a className="underline" href={`/player/${p.public_id}`} target="_blank" rel="noreferrer">Public profile</a>}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Games" value={num(st.games)} sub={`${st.in_progress} unfinished`} />
        <Kpi label="Won" value={num(st.won)} sub={`${pct(st.won, finished)} of finished`} />
        <Kpi label="Accuracy" value={st.accuracy == null ? '—' : `${Math.round(st.accuracy * 100)}%`} sub={`avg score ${st.avg_score ?? '—'} · best ${st.best_score ?? '—'}`} />
        <Kpi label="Time on site" value={dur(d.time_on_site.total_sec || null)} sub={`${d.time_on_site.sessions} visits tracked · ${dur(st.play_sec)} in games`} />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <h4 className="mb-1 text-sm font-bold">Profile</h4>
          <Row k="Country" v={country(p?.country)} />
          <Row k="Language" v={p?.language ?? '—'} />
          <Row k="Time zone" v={p?.timezone ?? '—'} />
          <Row k="Daily reminder" v={<ReminderBadge r={reminder} />} />
          <Row k="Avatar" v={p?.avatar ?? '—'} />
          <Row k="Account created" v={when(d.joined_at)} />
          <Row k="Came from" v={SOURCE[d.source ?? "direct"] ?? d.source} />
          {d.campaign && <Row k="Campaign" v={d.campaign} />}
          {d.sources.length > 1 && <Row k="All sources seen" v={d.sources.join(', ')} />}
        </div>
        <div>
          <h4 className="mb-1 text-sm font-bold">Activity</h4>
          <Row k="First seen" v={when(d.first_seen)} />
          <Row k="Last seen" v={`${when(d.last_seen)} (${ago(d.last_seen)})`} />
          <Row k="Days played" v={st.days_played} />
          <Row k="Avg game length" v={dur(st.avg_game_sec)} />
          <Row k="Avg visit" v={dur(d.time_on_site.avg_sec)} />
          <Row k="Achievements" v={d.achievements.length} />
          <Row k="Shares" v={d.events.result_shared ?? 0} />
        </div>
      </div>
      {did.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-bold">What they did</h4>
          <HBars rows={did} color={C2} />
        </div>
      )}
      <div data-testid="player-atlas">
        <h4 className="mb-1 text-sm font-bold">Learn about countries</h4>
        <div className="grid gap-x-5 md:grid-cols-2">
          <Row k="Times they went there" v={atlas ? num(atlas.visits) : '—'} />
          <Row k="Time spent there" v={atlas ? dur(atlas.total_sec || null) : '—'} />
          <Row k="Avg visit" v={atlas ? dur(atlas.avg_sec) : '—'} />
          <Row k="Places opened" v={atlas ? `${num(atlas.places)} of ${ATLAS_TOTAL}` : '—'} />
          <Row k="Last visit" v={atlas?.last_visit ? `${when(atlas.last_visit)} (${ago(atlas.last_visit)})` : '—'} />
        </div>
      </div>
      <div>
        <h4 className="mb-2 text-sm font-bold">Games ({st.games})</h4>
        <div className="max-h-72 overflow-auto rounded-xl border border-fg/10">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[var(--panel-solid)] text-[var(--muted)]">
              <tr>{['Started', 'Mode', 'Result', 'Round', 'Score', 'Correct / missed / wrong', 'Time'].map((h) => <th key={h} className="px-2 py-1.5 text-start font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {games.shown.map((g) => (
                <tr key={g.started_at} className="border-t border-fg/5">
                  <td className="px-2 py-1.5">{when(g.started_at)}</td>
                  <td className="px-2">{MODE[g.kind] ?? g.kind}{g.continent ? ` · ${CONTINENT[g.continent] ?? g.continent}` : ''}</td>
                  <td className="px-2"><Badge tone={g.status === 'won' ? 'good' : g.status === 'lost' ? 'bad' : 'neutral'}>{g.status === 'in_progress' ? 'unfinished' : g.status}</Badge></td>
                  <td className="px-2 tabular-nums">{g.round}/{g.rounds}</td>
                  <td className="px-2 tabular-nums">{g.status === 'in_progress' ? '—' : g.score}</td>
                  <td className="px-2 tabular-nums">{g.correct} / {g.missed} / {g.incorrect}</td>
                  <td className="px-2 tabular-nums">{dur(g.sec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={games.page} total={games.total} onPage={games.setPage} />
      </div>
    </div>
  );
}
