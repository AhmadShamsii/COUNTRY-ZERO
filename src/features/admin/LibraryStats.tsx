import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui';
import { adminApi, FRESHNESS_LABEL, STAGE_LABEL, type FreshnessStatus, type LibraryRow, type Stage } from './adminApi';

/** The library milestone from the brief. It is a goal for quality-checked questions, not a target to pad. */
const MILESTONE = 500;

/** One horizontal bar list: label, a single-hue bar scaled to the largest value, and the count in text ink. */
function Bars({ title, rows, testId, total }: { title: string; rows: { key: string; label: string; n: number; to?: string }[]; testId: string; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <Card data-testid={testId}>
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      {rows.length ? (
        <ul className="space-y-1.5 text-sm">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[minmax(0,13rem)_minmax(0,1fr)_2.5rem] items-center gap-2" title={`${r.label}: ${r.n} of ${total}`}>
              <span className="truncate">{r.to ? <Link className="underline" to={r.to}>{r.label}</Link> : r.label}</span>
              <span className="h-2.5 rounded-e bg-fg/5">
                <span className="block h-full rounded-e bg-[var(--primary)]" style={{ width: `${(r.n / max) * 100}%`, minWidth: r.n ? 3 : 0 }} />
              </span>
              <span className="text-end tabular-nums">{r.n}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-[var(--muted)]">Nothing yet.</p>
      )}
    </Card>
  );
}

function tally(rows: LibraryRow[], key: (r: LibraryRow) => string | null | undefined) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = key(r) || 'none';
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

/** Library overview for the admin dashboard: where questions are in the pipeline, what they cover and how fresh they are. */
export function LibraryStats() {
  const lib = useQuery({ queryKey: ['admin', 'library'], queryFn: adminApi.library });
  const groups = useQuery({ queryKey: ['admin', 'groups'], queryFn: adminApi.groups });
  if (!lib.data) return null;
  const rows = lib.data.filter((r) => !r.is_fixture);
  const live = rows.filter((r) => r.status === 'published');
  const groupName = (id: string) => groups.data?.find((g) => g.id === id)?.name ?? id;
  const pct = Math.min(100, Math.round((live.length / MILESTONE) * 100));
  return (
    <section className="space-y-3" data-testid="library-stats">
      <h2 className="font-bold">Question library</h2>
      <p className="text-sm text-[var(--muted)]">
        Where every question is in the pipeline, which topics the playable pool covers, and which questions need a fresh look. Counts include every
        question except test fixtures.
      </p>
      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold">Published questions towards the {MILESTONE} milestone</span>
          <span className="tabular-nums" data-testid="library-milestone">
            {live.length} of {MILESTONE}
          </span>
        </div>
        <div className="mt-2 h-3 rounded-full bg-fg/5" role="progressbar" aria-valuemin={0} aria-valuemax={MILESTONE} aria-valuenow={live.length} aria-label="Published questions">
          <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-[var(--muted)]">
          Only verified questions count. {rows.filter((r) => r.stage === 'ready_for_review').length} more are ready for your review in the Question Library.
        </p>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Bars
          title="All questions by stage"
          testId="stats-stage"
          total={rows.length}
          rows={tally(rows, (r) => r.stage).map(([k, n]) => ({ key: k, label: STAGE_LABEL[k as Stage] ?? k, n, to: `/admin/questions?stage=${k}` }))}
        />
        <Bars title="Published questions by category group" testId="stats-group" total={live.length} rows={tally(live, (r) => r.group_id).map(([k, n]) => ({ key: k, label: k === 'none' ? 'No group' : groupName(k), n }))} />
        <Bars
          title="Published questions by freshness"
          testId="stats-freshness"
          total={live.length}
          rows={tally(live, (r) => r.freshness_status ?? 'current').map(([k, n]) => ({ key: k, label: FRESHNESS_LABEL[k as FreshnessStatus] ?? k, n, to: `/admin/questions?freshness=${k}` }))}
        />
        <Bars title="Published questions by source" testId="stats-source" total={live.length} rows={tally(live, (r) => r.source_name).slice(0, 8).map(([k, n]) => ({ key: k, label: k === 'none' ? 'No source' : k, n }))} />
      </div>
    </section>
  );
}
