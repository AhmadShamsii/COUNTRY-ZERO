import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { Badge, Button, Card, PageSpinner } from '@/components/ui';
import { BY_ID } from '@/features/countries/registry';
import { adminApi, adminRpc } from './adminApi';
import { errText, H1, inputCls, Msg } from './common';

type Check = 'found' | 'not_found' | 'unavailable' | 'blocked';
interface ResearchResult {
  job_id?: number;
  item?: { id: number; status: string; question_id?: string; error?: string };
  error?: string;
}

const ERRORS: Record<string, string> = {
  ai_not_configured: 'Research is not set up yet: the ANTHROPIC_API_KEY secret is missing on the discovery-worker function.',
  daily_limit_reached: 'The daily research limit has been reached. Try again tomorrow or raise discovery_daily_item_limit in Settings.',
  too_many_active_jobs: 'Too many discovery jobs are running. Wait for one to finish, or pause one in Question Discovery.',
  forbidden: 'Only administrators can research questions.',
};

async function research(text: string): Promise<ResearchResult> {
  const { data, error } = await supabase.functions.invoke('discovery-worker', { body: { action: 'research', text } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
    if (ctx?.status === 404) throw new Error('The discovery-worker function is not deployed yet (see docs/DEPLOYMENT.md).');
    throw new Error(ERRORS[body?.error] ?? body?.error ?? error.message);
  }
  return data as ResearchResult;
}

/** Add Question: create one by hand, or describe it and let research prepare a candidate to review. */
export function AddQuestionPage() {
  const [text, setText] = useState('');
  const [questionId, setQuestionId] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: research,
    onSuccess: (r) => {
      if (r.item?.question_id) setQuestionId(r.item.question_id);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length >= 5) run.mutate(text.trim());
  };
  const failed = run.data && !run.data.item?.question_id;
  return (
    <div className="space-y-5" data-testid="add-question">
      <H1>Add a question</H1>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <h3 className="font-bold">Create manually</h3>
          <p className="text-sm text-[var(--muted)]">Write the statement and choose the countries or a dataset rule yourself, with your own sources.</p>
          <Link to="/admin/questions/new/manual">
            <Button variant="secondary" data-testid="add-manual">
              Open the editor
            </Button>
          </Link>
        </Card>
        <Card className="space-y-3">
          <h3 className="font-bold">Research it for me</h3>
          <form onSubmit={submit} className="space-y-2">
            <textarea
              className={inputCls}
              rows={3}
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Enter a question or topic you want to add..."
              aria-label="Question or topic to research"
              data-testid="research-text"
            />
            <p className="text-xs text-[var(--muted)]">
              An AI looks for official sources and proposes answers. The server then checks every quoted sentence on the source page. You review everything before
              it can be used.
            </p>
            <Button type="submit" disabled={run.isPending || text.trim().length < 5} data-testid="research-run">
              {run.isPending ? (
                <>
                  <span className="cz-spinner" aria-hidden /> Researching (up to two minutes)…
                </>
              ) : (
                'Research'
              )}
            </Button>
          </form>
          {run.error && <Msg m={{ ok: false, text: errText(run.error) }} />}
          {failed && (
            <Msg m={{ ok: false, text: run.data!.error ? (ERRORS[run.data!.error] ?? run.data!.error) : `Research did not produce a candidate: ${run.data!.item?.error ?? run.data!.item?.status}. It will be retried automatically, or press Research again.` }} />
          )}
        </Card>
      </div>
      {questionId && <ResearchReview id={questionId} onRetry={() => run.mutate(text.trim())} retrying={run.isPending} />}
    </div>
  );
}

/** Review screen for a researched candidate. Unverified AI answers are never shown as verified. */
export function ResearchReview({ id, onRetry, retrying }: { id: string; onRetry?: () => void; retrying?: boolean }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['admin', 'question', id], queryFn: () => adminApi.question(id) });
  const ev = useQuery({ queryKey: ['admin', 'evidence', id], queryFn: () => adminApi.evidence(id) });
  const preview = useQuery({ queryKey: ['admin', 'validate', id], queryFn: () => adminApi.validate(id) });
  const [checked, setChecked] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const act = useMutation({
    mutationFn: async (a: 'approve' | 'reject' | 'draft') => {
      if (a === 'approve') return adminRpc('admin_approve_researched', { p_id: id, p_confirm_checked: checked, p_note: null });
      if (a === 'reject') return adminApi.setStatus(id, 'rejected', 'Rejected after research review');
      return null;
    },
    onSuccess: (_d, a) => {
      void refresh();
      if (a === 'approve') setMsg({ ok: true, text: 'Approved and added to the published library.' });
      else if (a === 'reject') setMsg({ ok: true, text: 'Rejected. It stays in the library as rejected.' });
      else nav(`/admin/questions?open=${id}`);
    },
    onError: (e) => setMsg({ ok: false, text: errText(e) }),
  });
  const resolve = useMutation({
    mutationFn: ({ c, keep }: { c: string; keep: boolean }) => adminRpc('admin_resolve_uncertain', { p_id: id, p_country: c, p_keep: keep }),
    onSuccess: () => void refresh(),
    onError: (e) => setMsg({ ok: false, text: errText(e) }),
  });
  if (q.isLoading) return <PageSpinner />;
  if (!q.data) return null;
  const d = q.data;
  const ai = (d.ai_payload ?? {}) as { ambiguities?: string[]; unresolved?: string[]; sources_checked?: { url: string; status: string; http: number | null }[]; model?: string };
  const isRule = d.answer_type === 'attribute_rule';
  const answers = isRule ? (preview.data?.matching ?? []) : d.explicit_country_ids;
  const name = (c: string) => BY_ID.get(c)?.name ?? c;
  const checkOf = (c: string): Check | undefined => (ev.data?.some((e) => e.country_ids.includes(c)) ? 'found' : undefined);
  const done = d.status === 'published' || d.status === 'rejected';
  return (
    <Card className="space-y-4" data-testid="research-review">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-bold">Review the candidate</h3>
        <Badge tone={isRule ? 'good' : 'warn'}>{isRule ? 'Answers from a cited dataset' : 'Answers proposed by AI: check them'}</Badge>
      </div>
      <p className="text-base font-semibold" data-testid="review-statement">
        {d.statement}
      </p>
      {d.definition && <p className="text-sm text-[var(--muted)]">{d.definition}</p>}
      <section>
        <p className="mb-1 text-sm font-semibold">
          {isRule ? `Countries eliminated (${answers.length}), computed by the database from ${d.source_name || 'the dataset'}` : `Countries with a quoted sentence found on the source page (${answers.length})`}
        </p>
        <ul className="flex flex-wrap gap-1.5" data-testid="review-answers">
          {answers.map((c) => (
            <li key={c}>
              <Badge tone="good">
                {name(c)}
                {!isRule && checkOf(c) === 'found' ? ' ✓' : ''}
              </Badge>
            </li>
          ))}
        </ul>
      </section>
      {!isRule && d.uncertain_country_ids.length > 0 && (
        <section data-testid="review-uncertain">
          <p className="mb-1 text-sm font-semibold text-[var(--gold)]">Not confirmed ({d.uncertain_country_ids.length}): the AI listed these, but its quote was not found on the page</p>
          <ul className="space-y-1">
            {d.uncertain_country_ids.map((c) => (
              <li key={c} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-32">{name(c)}</span>
                <Button size="sm" variant="ghost" disabled={done} onClick={() => resolve.mutate({ c, keep: true })} data-testid={`keep-${c}`}>
                  I checked: keep it
                </Button>
                <Button size="sm" variant="ghost" disabled={done} onClick={() => resolve.mutate({ c, keep: false })} data-testid={`drop-${c}`}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!isRule && (
        <section>
          <p className="mb-1 text-sm font-semibold">Sources</p>
          <ul className="space-y-1 text-xs">
            {(ai.sources_checked ?? []).map((s) => (
              <li key={s.url} className="flex flex-wrap items-center gap-2">
                <Badge tone={s.status === 'ok' ? 'good' : 'bad'}>{s.status === 'ok' ? 'page reached' : s.status === 'blocked' ? 'not allowed' : `unavailable${s.http ? ` (${s.http})` : ''}`}</Badge>
                <a href={s.url} target="_blank" rel="noreferrer noopener" className="break-all underline">
                  {s.url}
                </a>
              </li>
            ))}
          </ul>
          {(ev.data ?? []).length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer">Quoted sentences found on the pages ({ev.data!.length})</summary>
              <ul className="mt-1 space-y-1">
                {ev.data!.map((e) => (
                  <li key={e.id}>
                    <strong>{e.country_ids.map(name).join(', ')}:</strong> “{e.excerpt}”
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
      {((ai.ambiguities ?? []).length > 0 || (ai.unresolved ?? []).length > 0) && (
        <section className="rounded-lg bg-fg/5 p-3 text-sm">
          {(ai.ambiguities ?? []).length > 0 && (
            <>
              <p className="font-semibold">Points to check</p>
              <ul className="list-disc ps-5">
                {ai.ambiguities!.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </>
          )}
          {(ai.unresolved ?? []).length > 0 && <p className="mt-1 text-xs">Names that are not playable countries and were ignored: {ai.unresolved!.join(', ')}</p>}
        </section>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer text-[var(--muted)]">Advanced details</summary>
        <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-[10rem_1fr]">
          <dt className="text-[var(--muted)]">Included</dt>
          <dd>{d.inclusion_criteria || '—'}</dd>
          <dt className="text-[var(--muted)]">Excluded</dt>
          <dd>{d.exclusion_criteria || '—'}</dd>
          <dt className="text-[var(--muted)]">Time frame</dt>
          <dd>
            {d.temporal_scope} {d.reference_period}
          </dd>
          <dt className="text-[var(--muted)]">Difficulty</dt>
          <dd>{d.difficulty}</dd>
          <dt className="text-[var(--muted)]">Researched by</dt>
          <dd>{ai.model ?? '—'}</dd>
        </dl>
        <Link to={`/admin/questions/${id}`} className="mt-2 inline-block text-xs underline">
          Edit every field in the full editor
        </Link>
      </details>
      {!isRule && !done && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" data-testid="review-confirm" />
          <span>I opened the sources, checked every country above, and the list is complete for the definition.</span>
        </label>
      )}
      <Msg m={msg} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => act.mutate('approve')} disabled={done || act.isPending || (!isRule && (!checked || d.uncertain_country_ids.length > 0))} data-testid="review-approve">
          Approve and add
        </Button>
        <Button variant="secondary" onClick={() => act.mutate('draft')} disabled={act.isPending} data-testid="review-draft">
          Save draft
        </Button>
        <Button variant="ghost" onClick={() => act.mutate('reject')} disabled={done || act.isPending} data-testid="review-reject">
          Reject
        </Button>
        {onRetry && (
          <Button variant="ghost" onClick={onRetry} disabled={retrying} data-testid="review-retry">
            Retry research
          </Button>
        )}
      </div>
    </Card>
  );
}

/** Review screen for one researched candidate, opened from a discovery job or the candidate list. */
export function ResearchReviewPage() {
  const { id } = useParams();
  return (
    <div className="space-y-4" data-testid="research-review-page">
      <Link className="text-sm underline" to="/admin/discovery">
        ← Back to Question Discovery
      </Link>
      {id && <ResearchReview id={id} />}
    </div>
  );
}
