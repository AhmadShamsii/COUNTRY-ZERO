import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type QuestionReport, type ReportStatus } from '@/services/api';
import { Badge, Button, ErrorBox, PageSpinner } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { H1, Msg, errText, inputCls } from './common';

const STATUSES: ReportStatus[] = ['pending_review', 'needs_investigation', 'accepted', 'rejected'];
const TONE: Record<string, 'warn' | 'accent' | 'good' | 'neutral'> = { pending_review: 'warn', needs_investigation: 'accent', accepted: 'good', rejected: 'neutral' };

/**
 * Player reports ("Should something else count?"). Reviewing a report only records a decision;
 * changing the question is a separate, versioned edit in the question editor, and published
 * challenges keep their snapshot either way.
 */
export function ReportsPage() {
  const [status, setStatus] = useState<string>('pending_review');
  const q = useQuery({ queryKey: ['admin', 'reports', status], queryFn: () => api.adminReports(status || null) });
  return (
    <div className="space-y-4" data-testid="admin-reports">
      <H1
        actions={
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter">
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace('_', ' ')}
              </option>
            ))}
          </select>
        }
      >
        Question reports
      </H1>
      <p className="text-xs text-[var(--muted)]">Reports never change a question or a score by themselves. To fix a question, edit it (a new version) from the question link.</p>
      {q.isLoading ? <PageSpinner /> : q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.data!.length === 0 ? <p className="text-sm text-[var(--muted)]">No reports.</p> : (
        <ul className="space-y-3">
          {q.data!.map((r) => (
            <ReportCard key={r.id} r={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportCard({ r }: { r: QuestionReport }) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState(r.admin_notes ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const update = async (s: ReportStatus) => {
    setBusy(true);
    setMsg(null);
    try {
      await api.adminUpdateReport(r.id, s, notes);
      setMsg({ ok: true, text: `Marked ${s.replace('_', ' ')}` });
      void qc.invalidateQueries({ queryKey: ['admin', 'reports'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm" data-testid={`report-${r.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[r.status] ?? 'neutral'}>{r.status.replace('_', ' ')}</Badge>
        <span className="text-xs text-[var(--muted)]">
          #{r.id} · {new Date(r.created_at).toLocaleString()} · {r.reporter}
          {r.reporter_is_guest ? ' (guest)' : ''} · round {r.round_no} · question v{r.version ?? '?'}
        </span>
        <Link to={`/admin/questions/${r.question_id}`} className="ms-auto text-xs text-[var(--coral)] underline">
          Open question
        </Link>
      </div>
      <p className="font-semibold">{r.statement}</p>
      {r.suggested_country_ids.length > 0 && (
        <p className="text-xs">
          <span className="text-[var(--muted)]">Countries: </span>
          {r.suggested_country_ids.map((id) => countryName(id, 'en')).join(', ')}
        </p>
      )}
      <p className="whitespace-pre-wrap rounded-lg bg-black/20 p-2">{r.explanation}</p>
      {r.supporting_source_url && (
        <p className="text-xs">
          Source given:{' '}
          <a href={r.supporting_source_url} target="_blank" rel="noreferrer noopener nofollow" className="break-all underline">
            {r.supporting_source_url}
          </a>
        </p>
      )}
      <textarea className={inputCls} rows={2} maxLength={2000} placeholder="Admin notes" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Admin notes" />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void update('needs_investigation')}>Needs investigation</Button>
        <Button size="sm" disabled={busy} onClick={() => void update('accepted')}>Accept</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void update('rejected')}>Reject</Button>
      </div>
      <Msg m={msg} />
    </li>
  );
}

export function FeedbackPage() {
  const q = useQuery({ queryKey: ['admin', 'feedback'], queryFn: api.adminFeedback });
  return (
    <div className="space-y-4">
      <H1>Feedback and contact</H1>
      {q.isLoading ? <PageSpinner /> : q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.data!.length === 0 ? <p className="text-sm text-[var(--muted)]">No messages yet.</p> : (
        <ul className="space-y-3">
          {q.data!.map((f) => (
            <li key={f.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
              <div className="mb-1 flex flex-wrap gap-2 text-xs text-[var(--muted)]">
                <Badge>{f.kind}</Badge>
                {typeof f.created_at === 'string' && <span>{new Date(f.created_at).toLocaleString()}</span>}
                {typeof f.display_name === 'string' && <span>{f.display_name}</span>}
                {f.contact && <span>· contact: {f.contact}</span>}
              </div>
              <p className="whitespace-pre-wrap">{f.message}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
