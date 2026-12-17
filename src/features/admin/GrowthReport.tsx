import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Card, ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi, type GrowthReport, type GrowthSummary } from './adminApi';

/**
 * Weekly retention report and monthly growth review (migration 101): one period next to the period
 * of the same length just before it, the sources that brought new players, the rounds where games
 * were lost and the clues players reported. Meant to be read once a week and once a month.
 */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

type PeriodKey = 'week' | 'month' | 'last-month';
export function periodRange(key: PeriodKey, now = new Date()): [string, string] {
  if (key === 'week') return [iso(addDays(now, -7)), iso(addDays(now, -1))];
  if (key === 'month') return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)];
  return [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))];
}
const PERIODS: [PeriodKey, string, string][] = [
  ['week', 'Weekly retention report', 'Last 7 full days vs the 7 days before'],
  ['month', 'Monthly growth review: this month', 'Month so far vs the same number of days before it'],
  ['last-month', 'Monthly growth review: last month', 'Last calendar month vs the days before it'],
];

const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString());
const rate = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const fmtRate = (r: number | null) => (r == null ? '—' : `${r}%`);

function Delta({ cur, prev, unit = '' }: { cur: number | null; prev: number | null; unit?: string }) {
  if (cur == null || prev == null) return null;
  const d = Math.round((cur - prev) * 10) / 10;
  if (!d) return <span className="text-xs text-[var(--muted)]">same as before</span>;
  return <span className={clsx('text-xs font-semibold', d > 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>{d > 0 ? '▲' : '▼'} {Math.abs(d)}{unit} vs before ({prev}{unit})</span>;
}
function Tile({ label, value, sub, help }: { label: string; value: ReactNode; sub?: ReactNode; help?: string }) {
  return (
    <div className="rounded-xl border border-fg/10 bg-[var(--chip)] p-4" title={help}>
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-1 cz-num text-2xl">{value}</p>
      {sub && <p className="mt-0.5">{sub}</p>}
    </div>
  );
}

/** Plain-language takeaways for the period, most useful first. */
export function takeaways(r: GrowthReport, label: (src: string) => string): string[] {
  const out: string[] = [];
  const c = r.summary.cur;
  const p = r.summary.prev;
  if (p.players_per_day) {
    const ch = Math.round(((c.players_per_day - p.players_per_day) / p.players_per_day) * 100);
    out.push(`Players a day ${ch >= 0 ? 'rose' : 'fell'} ${Math.abs(ch)}% (${p.players_per_day} → ${c.players_per_day}).`);
  }
  const grew = [...r.sources].filter((s) => s.cur > s.prev).sort((a, b) => b.cur - b.prev - (a.cur - a.prev))[0];
  if (grew) out.push(`${label(grew.src)} grew the most: ${grew.prev} → ${grew.cur} new players. Do more of whatever drove it.`);
  const fell = [...r.sources].filter((s) => s.prev > s.cur).sort((a, b) => b.prev - b.cur - (a.prev - a.cur))[0];
  if (fell && fell.prev - fell.cur >= 3) out.push(`${label(fell.src)} dropped: ${fell.prev} → ${fell.cur}. Check the listing or link is still up.`);
  const win = rate(c.first_won, c.first_done);
  if (win != null && win < 35) out.push(`Only ${win}% of new players won their first game. New players who lose rarely come back, so make early rounds easier.`);
  const h = r.hardest[0];
  if (h && h.reached >= 5) out.push(`Hardest clue: "${h.statement}" ended ${h.lost_here} of ${h.reached} games that reached it (${rate(h.lost_here, h.reached)}%). Consider rewording, moving it later or retiring it.`);
  if (r.reports.length) out.push(`${r.reports.reduce((k, x) => k + x.n, 0)} open player reports on ${r.reports.length} clues are waiting in Reports.`);
  return out;
}

export function GrowthReportPanel({ tz, sourceLabel }: { tz: string; sourceLabel: (src: string) => string }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<PeriodKey>('week');
  const [from, to] = periodRange(key);
  // Collapsed by default (Ahmad, 17 Dec): the report is only fetched once it is opened.
  const q = useQuery({ queryKey: ['admin', 'growth-report', key, from, to], queryFn: () => adminApi.growthReport(from, to, tz), staleTime: 300_000, enabled: open });
  const meta = PERIODS.find(([k]) => k === key)!;
  return (
    <Card data-testid="growth-report">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2 text-left" data-testid="growth-report-toggle">
          <span aria-hidden className={clsx('inline-block text-sm transition-transform', open && 'rotate-90')}>▶</span>
          <span>
            <span className="block font-bold">{meta[1]}</span>
            <span className="block text-xs text-[var(--muted)]">{meta[2]} · {from} to {to}</span>
          </span>
        </button>
        {open && (
          <div className="flex flex-wrap gap-1 rounded-xl bg-[var(--chip)] p-1 ring-1 ring-fg/10">
            {PERIODS.map(([k, , ]) => (
              <button key={k} type="button" onClick={() => setKey(k)}
                className={clsx('rounded-lg px-3 py-1.5 text-sm font-semibold', key === k ? 'bg-[var(--panel-solid)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--text)]')}>
                {k === 'week' ? 'Week' : k === 'month' ? 'This month' : 'Last month'}
              </button>
            ))}
          </div>
        )}
      </div>
      {open && (q.isLoading ? <PageSpinner /> : q.error || !q.data ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : <ReportBody r={q.data} sourceLabel={sourceLabel} />)}
    </Card>
  );
}

function ReportBody({ r, sourceLabel }: { r: GrowthReport; sourceLabel: (src: string) => string }) {
  const c: GrowthSummary = r.summary.cur;
  const p: GrowthSummary = r.summary.prev;
  const notes = takeaways(r, sourceLabel);
  return (
    <div className="mt-4 space-y-4">
      {notes.length > 0 && (
        <ul className="list-disc space-y-1 rounded-xl bg-[var(--chip)] px-6 py-3 text-sm ring-1 ring-fg/10" data-testid="growth-takeaways">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Players a day" value={num(c.players_per_day)} sub={<Delta cur={c.players_per_day} prev={p.players_per_day} />} help="Average players who started a game, per day." />
        <Tile label="New players" value={num(c.new_players)} sub={<Delta cur={c.new_players} prev={p.new_players} />} help="First game ever in this period." />
        <Tile label="Won first game" value={fmtRate(rate(c.first_won, c.first_done))} sub={<Delta cur={rate(c.first_won, c.first_done)} prev={rate(p.first_won, p.first_done)} unit="%" />}
          help="Of new players who finished their first game, how many won it." />
        <Tile label="Came back next day" value={fmtRate(rate(c.d1, c.d1_n))} sub={<Delta cur={rate(c.d1, c.d1_n)} prev={rate(p.d1, p.d1_n)} unit="%" />}
          help="New players who played again the day after their first game (only players whose next day has ended)." />
        <Tile label="Games played" value={num(c.games)} sub={<Delta cur={c.games} prev={p.games} />} />
        <Tile label="Results shared" value={num(c.shares)} sub={<Delta cur={c.shares} prev={p.shares} />} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-x-auto">
          <h4 className="mb-1 text-sm font-bold">New players by source</h4>
          <table className="w-full text-sm" data-testid="growth-sources">
            <thead className="text-xs text-[var(--muted)]"><tr><th className="px-2 py-1 text-start">Source</th><th className="px-2 text-end">Now</th><th className="px-2 text-end">Before</th><th className="px-2 text-end">Change</th></tr></thead>
            <tbody>
              {r.sources.slice(0, 12).map((s) => (
                <tr key={s.src} className="border-t border-fg/5">
                  <td className="px-2 py-1.5">{sourceLabel(s.src)}</td>
                  <td className="px-2 text-end tabular-nums">{s.cur}</td>
                  <td className="px-2 text-end tabular-nums text-[var(--muted)]">{s.prev}</td>
                  <td className={clsx('px-2 text-end tabular-nums', s.cur > s.prev ? 'text-[#16a34a]' : s.cur < s.prev ? 'text-[#dc2626]' : 'text-[var(--muted)]')}>{s.cur - s.prev > 0 ? '+' : ''}{s.cur - s.prev}</td>
                </tr>
              ))}
              {!r.sources.length && <tr><td colSpan={4} className="px-2 py-4 text-[var(--muted)]">No new players yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto">
          <h4 className="mb-1 text-sm font-bold">Where games were lost</h4>
          <table className="w-full text-sm" data-testid="growth-hardest">
            <thead className="text-xs text-[var(--muted)]"><tr><th className="px-2 py-1 text-start">Clue</th><th className="px-2 text-end">Lost here</th><th className="px-2 text-end">Reached</th></tr></thead>
            <tbody>
              {r.hardest.map((h) => (
                <tr key={h.question_id} className="border-t border-fg/5">
                  <td className="px-2 py-1.5"><Link className="underline-offset-2 hover:underline" to={`/admin/library/questions/${h.question_id}`}>{h.statement}</Link></td>
                  <td className="px-2 text-end tabular-nums">{h.lost_here} <span className="text-xs text-[var(--muted)]">({fmtRate(rate(h.lost_here, h.reached))})</span></td>
                  <td className="px-2 text-end tabular-nums">{h.reached}</td>
                </tr>
              ))}
              {!r.hardest.length && <tr><td colSpan={3} className="px-2 py-4 text-[var(--muted)]">No lost games in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {r.reports.length > 0 && (
        <div>
          <h4 className="mb-1 text-sm font-bold">Clues players reported (open)</h4>
          <ul className="space-y-1 text-sm" data-testid="growth-reports">
            {r.reports.map((x) => (
              <li key={x.question_id}><span className="tabular-nums font-semibold">{x.n}×</span> {x.statement ?? 'Unknown clue'} · <Link className="underline" to="/admin/reports">review</Link></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
