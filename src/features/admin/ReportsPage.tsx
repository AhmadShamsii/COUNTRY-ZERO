import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type QuestionReport, type ReportStatus } from '@/services/api';
import { Badge, Button, ErrorBox, PageSpinner } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { H1, Msg, errText, inputCls } from './common';
import { adminRpc } from './adminApi';
import { supabase } from '@/lib/supabase';

const STATUSES: ReportStatus[] = ['pending_review', 'needs_investigation', 'accepted', 'rejected'];
/** Default view: reports nobody has answered yet (still pending and no message sent). */
const OPEN = 'open';
const TONE: Record<string, 'warn' | 'accent' | 'good' | 'neutral'> = { pending_review: 'warn', needs_investigation: 'accent', accepted: 'good', rejected: 'neutral' };

/**
 * Player reports ("Should something else count?"). Reviewing a report only records a decision;
 * changing the question is a separate, versioned edit in the question editor, and published
 * challenges keep their snapshot either way.
 */
export function ReportsPage() {
  const [status, setStatus] = useState<string>(OPEN);
  const q = useQuery({ queryKey: ['admin', 'reports', status], queryFn: () => api.adminReports(status === OPEN ? 'pending_review' : status || null) });
  // Once you message the player or press a status button, the report leaves the default view (it stays under the other filters).
  const rows = (q.data ?? []).filter((r) => status !== OPEN || !r.messaged_at);
  return (
    <div className="space-y-4" data-testid="admin-reports">
      <H1
        actions={
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter">
            <option value={OPEN}>Needs a response</option>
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
      <p className="text-xs text-[var(--muted)]">
        Needs investigation, Accept and Reject are labels for you only: the player is not told, and the question and scores do not change. To fix a
        question, edit it (a new version) from the question link. To tell the player something, use Message player: it reaches their bell as a
        one-way “Message from admin”. Once you do either, the report leaves “Needs a response”; pick another filter to see it again.
      </p>
      {q.isLoading ? <PageSpinner /> : q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : rows.length === 0 ? <p className="text-sm text-[var(--muted)]">{status === OPEN ? 'No reports waiting for a response.' : 'No reports.'}</p> : (
        <ul className="space-y-3">
          {rows.map((r) => (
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
      void qc.invalidateQueries({ queryKey: ['admin', 'inbox-counts'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-2 rounded-xl border border-fg/10 bg-[var(--chip)] p-4 text-sm" data-testid={`report-${r.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[r.status] ?? 'neutral'}>{r.status.replace('_', ' ')}</Badge>
        <span className="text-xs text-[var(--muted)]">
          #{r.id} · {new Date(r.created_at).toLocaleString()} · {r.reporter}
          {r.reporter_is_guest ? ' (guest)' : ''} · round {r.round_no} · question v{r.version ?? '?'}
        </span>
        <Link to={`/admin/questions/${r.question_id}`} className="ms-auto text-xs text-[var(--primary)] underline">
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
      <p className="whitespace-pre-wrap rounded-lg bg-fg/10 p-2">{r.explanation}</p>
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
      <MessagePlayer r={r} />
    </li>
  );
}

/** One-way note to the player who sent the report. It shows in their bell; they cannot reply. */
function MessagePlayer({ r }: { r: QuestionReport }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.adminMessageReporter(r.id, text.trim());
      setMsg({ ok: true, text: `Sent to ${r.reporter}'s notifications.` });
      setText('');
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['admin', 'reports'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'inbox-counts'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  if (r.can_message === false) return <p className="text-xs text-[var(--muted)]">This player's account no longer exists, so they can't be messaged.</p>;
  return (
    <div className="space-y-2 border-t border-fg/10 pt-2" data-testid="report-message">
      {r.admin_message && (
        <p className="text-xs">
          <span className="text-[var(--muted)]">You messaged them{r.messaged_at ? ` on ${new Date(r.messaged_at).toLocaleString()}` : ''}: </span>
          <span className="whitespace-pre-wrap">{r.admin_message}</span>
        </p>
      )}
      {open ? (
        <>
          <textarea
            className={inputCls}
            rows={3}
            maxLength={500}
            placeholder={`Message to ${r.reporter}. It appears in their bell as “Message from admin”; they can't reply.`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Message to player"
            data-testid="report-message-text"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy || !text.trim()} onClick={() => void send()} data-testid="report-message-send">
              Send message
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <span className="text-xs text-[var(--muted)]">{text.trim().length}/500</span>
          </div>
        </>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="report-message-open">
          {r.admin_message ? 'Send another message' : 'Message player'}
        </Button>
      )}
      <Msg m={msg} />
    </div>
  );
}

const DELIVERY: Record<string, { label: string; tone: 'good' | 'warn' | 'bad' | undefined; help: string }> = {
  sent: { label: 'Emailed', tone: 'good', help: 'Delivered to the admin inbox.' },
  pending: { label: 'Waiting to send', tone: 'warn', help: 'Stored; the next delivery run will email it.' },
  sending: { label: 'Sending', tone: 'warn', help: 'A delivery run is sending it now.' },
  retrying: { label: 'Will retry', tone: 'warn', help: 'The email service had a temporary problem. It retries automatically with growing gaps.' },
  not_configured: { label: 'Email not set up', tone: 'warn', help: 'The email service is not configured yet. The message is safe and will be sent once it is.' },
  failed: { label: 'Not delivered', tone: 'bad', help: 'Delivery failed permanently (for example a rejected sender). Fix the setting, then retry.' },
};

/** Feedback and contact inbox: every message is stored first; email delivery is tracked per message. */
export function FeedbackPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'feedback'], queryFn: api.adminFeedback });
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'feedback'] });
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setNote(null);
    try {
      await fn();
      await refresh();
      void qc.invalidateQueries({ queryKey: ['admin', 'inbox-counts'] });
    } catch (e) {
      setNote(errText(e));
    } finally {
      setBusy(null);
    }
  };
  const sendPending = () =>
    run('process', async () => {
      const { data, error } = await supabase.functions.invoke('send-feedback', { body: { action: 'process' } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        throw new Error(ctx?.status === 404 ? 'The send-feedback function is not deployed yet, so nothing can be emailed. Messages are stored safely.' : 'The delivery function could not be reached. Messages are stored safely; try again later.');
      }
      const d = data as { processed: number; sent: number };
      setNote(`Delivery run: ${d.sent} of ${d.processed} due message(s) emailed.`);
    });
  const rows = (q.data ?? []).filter((f) => filter === 'all' || f.review_status !== 'resolved');
  const waiting = (q.data ?? []).filter((f) => f.delivery_status !== 'sent').length;
  const notConfigured = (q.data ?? []).some((f) => f.delivery_status === 'not_configured');
  return (
    <div className="space-y-4" data-testid="feedback-admin">
      <H1
        actions={
          <Button size="sm" variant="secondary" onClick={sendPending} disabled={busy === 'process'} data-testid="feedback-process">
            Send waiting emails{waiting ? ` (${waiting})` : ''}
          </Button>
        }
      >
        Feedback and contact
      </H1>
      {notConfigured && (
        <p className="rounded-xl bg-[var(--gold)]/15 p-3 text-sm" data-testid="feedback-not-configured">
          Email delivery is not set up yet (the server has no email key or recipient). Messages are stored and listed here, and they are emailed automatically once it is configured.
        </p>
      )}
      {note && (
        <p role="status" className="rounded-xl bg-[var(--chip)] p-3 text-sm">
          {note}
        </p>
      )}
      <div className="flex gap-2 text-xs">
        {(['open', 'all'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 ring-1 ring-fg/15 ${filter === f ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'bg-[var(--chip)]'}`}>
            {f === 'open' ? 'Not resolved' : 'All'}
          </button>
        ))}
      </div>
      {q.isLoading ? (
        <PageSpinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <p className="rounded-xl bg-[var(--chip)] p-6 text-center text-sm text-[var(--muted)]">{filter === 'open' ? 'Nothing waiting for review.' : 'No messages yet.'}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((f) => {
            const d = DELIVERY[f.delivery_status] ?? DELIVERY.pending;
            return (
              <li key={f.id} className="rounded-xl border border-fg/10 bg-[var(--chip)] p-4 text-sm" data-testid="feedback-row" data-delivery={f.delivery_status} data-review={f.review_status}>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                  <Badge>{f.kind}</Badge>
                  <Badge>{f.category}</Badge>
                  <span>{new Date(f.created_at).toLocaleString()}</span>
                  <span>· {f.display_name}</span>
                  {f.contact && <span>· reply to {f.contact}</span>}
                  <span className="ms-auto" title={d.help}>
                    <Badge tone={d.tone}>{d.label}</Badge>
                  </span>
                  <Badge tone={f.review_status === 'resolved' ? 'good' : undefined}>{f.review_status}</Badge>
                </div>
                <p className="whitespace-pre-wrap">{f.message}</p>
                {Object.keys(f.context).length > 0 && (
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    {Object.entries(f.context)
                      .map(([k, v]) => `${k}: ${String(v)}`)
                      .join(' · ')}
                  </p>
                )}
                {f.delivery_status !== 'sent' && (
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    {d.help} Attempts: {f.delivery_attempts}
                    {f.last_error ? ` · last error: ${f.last_error}` : ''}
                    {f.next_attempt_at && f.delivery_status !== 'failed' ? ` · next try after ${new Date(f.next_attempt_at).toLocaleString()}` : ''}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {f.review_status !== 'reviewed' && (
                    <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run(`r${f.id}`, () => adminRpc('admin_update_feedback', { p_id: f.id, p_review_status: 'reviewed', p_note: null }))} data-testid="feedback-reviewed">
                      Mark reviewed
                    </Button>
                  )}
                  {f.review_status !== 'resolved' && (
                    <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run(`s${f.id}`, () => adminRpc('admin_update_feedback', { p_id: f.id, p_review_status: 'resolved', p_note: null }))} data-testid="feedback-resolved">
                      Mark resolved
                    </Button>
                  )}
                  {(f.delivery_status === 'failed' || f.delivery_status === 'not_configured') && (
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run(`t${f.id}`, () => adminRpc('admin_retry_feedback', { p_id: f.id }))} data-testid="feedback-retry">
                      Queue email again
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
