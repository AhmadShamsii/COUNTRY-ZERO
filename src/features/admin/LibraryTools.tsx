import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Dialog } from '@/components/ui';
import { adminApi, FRESHNESS_LABEL, type AuditReport, type BulkAction, type FreshnessStatus } from './adminApi';
import { errText, inputCls, Msg } from './common';

const ACTION: Record<BulkAction, { label: string; help: string }> = {
  approve: {
    label: 'Approve and publish',
    help: 'Publishes questions that are ready for review and whose answers come from a cited dataset rule. Questions with hand-made or AI-proposed answer sets are skipped: they need individual review.',
  },
  republish: { label: 'Refresh with latest data', help: 'Creates a new version of published dataset questions with the answers recomputed from the latest loaded data. Earlier challenges keep their own version.' },
  reject: { label: 'Reject', help: 'Marks the questions as rejected. They stay in the library. Published questions must be unpublished first.' },
  archive: { label: 'Archive', help: 'Moves the questions to the archive. They stay in the library. Published questions must be unpublished first.' },
};

export function FreshnessBadge({ s, note }: { s?: FreshnessStatus; note?: string }) {
  if (!s || s === 'current') return null;
  return (
    <span title={note} data-testid="freshness-badge">
      <Badge tone={s === 'outdated' ? 'bad' : 'warn'}>{FRESHNESS_LABEL[s]}</Badge>
    </span>
  );
}

/** Bulk actions on the selected questions. Every action needs the exact typed confirmation, checked again by the database. */
export function BulkBar({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [action, setAction] = useState<BulkAction | null>(null);
  const [typed, setTyped] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const expected = action ? `${action.toUpperCase()} ${ids.length}` : '';
  const run = useMutation({
    mutationFn: () => adminApi.bulkReview(ids, action!, typed),
    onSuccess: (r) => {
      setMsg({ ok: true, text: `${r.done} done${r.skipped.length ? `, ${r.skipped.length} skipped (${[...new Set(r.skipped.map((s) => s.reason))].join(', ')})` : ''}.` });
      setAction(null);
      setTyped('');
      void qc.invalidateQueries({ queryKey: ['admin'] });
      onDone();
    },
    onError: (e) => setMsg({ ok: false, text: errText(e) }),
  });
  return (
    <div className="space-y-2">
      {ids.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--chip)] p-2 text-sm" data-testid="bulk-bar">
          <span className="px-1 font-semibold">{ids.length} selected</span>
          {(Object.keys(ACTION) as BulkAction[]).map((a) => (
            <Button key={a} size="sm" variant={a === 'approve' ? 'primary' : 'ghost'} onClick={() => setAction(a)} data-testid={`bulk-${a}`}>
              {ACTION[a].label}
            </Button>
          ))}
        </div>
      )}
      <Msg m={msg} />
      <Dialog open={!!action} onOpenChange={(o) => !o && setAction(null)} title={action ? `${ACTION[action].label}: ${ids.length} question(s)` : ''} testId="bulk-dialog">
        {action && (
          <form
            className="space-y-3 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed === expected) run.mutate();
            }}
          >
            <p className="text-[var(--muted)]">{ACTION[action].help}</p>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold">
                Type <code className="rounded bg-fg/10 px-1">{expected}</code> to confirm
              </span>
              <input className={inputCls} value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus data-testid="bulk-confirm" />
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAction(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={typed !== expected || run.isPending} data-testid="bulk-run">
                {ACTION[action].label}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

/** Library audit: freshness, duplicates and unavailable sources. */
export function AuditPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const [r, setR] = useState<AuditReport | null>(null);
  const run = useMutation({ mutationFn: adminApi.audit, onSuccess: setR });
  return (
    <details className="rounded-xl border border-fg/10 p-3 text-sm" data-testid="audit-panel">
      <summary className="cursor-pointer font-semibold">Library audit: outdated data, duplicates and missing sources</summary>
      <p className="mt-2 text-xs text-[var(--muted)]">
        Checks every question against its data year and review date. A question is only taken out of play when a newer question that replaces it is published. Nothing is
        deleted.
      </p>
      <Button size="sm" className="mt-2" onClick={() => run.mutate()} disabled={run.isPending} data-testid="audit-run">
        {run.isPending ? 'Checking…' : 'Run audit'}
      </Button>
      {run.error && <Msg m={{ ok: false, text: errText(run.error) }} />}
      {r && (
        <div className="mt-3 space-y-3" data-testid="audit-result">
          <p>
            Published questions: {Object.entries(r.freshness).map(([k, n]) => `${FRESHNESS_LABEL[k as FreshnessStatus] ?? k}: ${n}`).join(' · ') || 'none'}
          </p>
          {r.attention.length > 0 && (
            <div>
              <p className="font-semibold">Needs attention ({r.attention.length})</p>
              <ul className="mt-1 max-h-64 space-y-1 overflow-auto">
                {r.attention.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2">
                    <FreshnessBadge s={a.freshness_status} note={a.note} />
                    <button type="button" className="text-start hover:underline" onClick={() => onOpen(a.id)}>
                      {a.statement}
                    </button>
                    <span className="text-xs text-[var(--muted)]">{a.note}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="font-semibold">Same answers as another published question ({r.duplicates.length})</p>
            {r.duplicates.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">None.</p>
            ) : (
              <ul className="mt-1 space-y-1 text-xs">
                {r.duplicates.map((d) => (
                  <li key={d.a + d.b}>
                    “{d.a_statement}” = “{d.b_statement}”
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="text-xs">Unavailable sources: {r.unavailable_sources.length ? r.unavailable_sources.map((s) => s.name).join(', ') : 'none flagged'}</p>
        </div>
      )}
    </details>
  );
}
