import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { Badge, Button, Card, ErrorBox } from '@/components/ui';
import { adminRpc } from './adminApi';
import { errText, H1, inputCls, Labeled, Msg } from './common';

interface JobItem { id: number; kind: string; topic: string | null; status: string; attempts: number; last_error: string | null; question_id: string | null; next_attempt_at: string | null }
interface Job {
  id: number; kind: 'single' | 'batch'; status: string; prompt: string; category_group: string | null; batch_size: number;
  items_total: number; items_done: number; items_failed: number; last_error: string | null; created_at: string; finished_at: string | null; items: JobItem[];
}
interface JobList { limits: { daily: number; max_batch: number; max_active: number; used_today: number }; jobs: Job[] }

const TONE: Record<string, 'neutral' | 'good' | 'bad' | 'warn' | 'accent'> = {
  queued: 'neutral', running: 'accent', retrying: 'warn', paused: 'warn', completed: 'good', done: 'good', failed: 'bad', cancelled: 'neutral',
};

const ERR: Record<string, string> = {
  too_many_active_jobs: 'Too many jobs are active. Pause, cancel or finish one first.',
  prompt_invalid: 'Describe the kind of questions you want in at least a few words.',
  batch_size_invalid: 'The batch size is outside the allowed range.',
  ai_not_configured: 'Research is not configured: the server has no Anthropic API key yet.',
};

async function processNow(jobId: number) {
  const { data, error } = await supabase.functions.invoke('discovery-worker', { body: { action: 'process', job_id: jobId, limit: 3 } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx?.status === 404) throw new Error('The discovery-worker function is not deployed yet (see docs/DEPLOYMENT.md).');
    const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
    throw new Error(ERR[body?.error] ?? body?.error ?? error.message);
  }
  return (data as { processed: unknown[] }).processed.length;
}

/** Batch discovery: an admin starts a job, the worker researches its items within daily limits, results wait for review. */
export function DiscoveryJobs({ groups }: { groups: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const jobs = useQuery({ queryKey: ['admin', 'discovery-jobs'], queryFn: () => adminRpc<JobList>('admin_list_discovery_jobs', { p_limit: 20 }), refetchInterval: 15_000 });
  const [prompt, setPrompt] = useState('');
  const [group, setGroup] = useState('');
  const [size, setSize] = useState(5);
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const fail = (e: unknown) => {
    const t = errText(e);
    setMsg({ ok: false, text: ERR[Object.keys(ERR).find((k) => t.includes(k)) ?? ''] ?? t });
  };

  const create = useMutation({
    mutationFn: () => adminRpc<number>('admin_create_discovery_job', { p_kind: 'batch', p_prompt: prompt.trim(), p_group: group || null, p_batch_size: size }),
    onSuccess: (id) => {
      setPrompt('');
      setOpen(id);
      setMsg({ ok: true, text: `Job ${id} queued. Use “Run now”, or let the scheduled worker pick it up.` });
      void refresh();
    },
    onError: fail,
  });
  const control = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'pause' | 'resume' | 'cancel' | 'retry' }) => adminRpc('admin_control_discovery_job', { p_id: id, p_action: action }),
    onSuccess: () => void refresh(),
    onError: fail,
  });
  const run = useMutation({
    mutationFn: processNow,
    onSuccess: (n) => {
      setMsg({ ok: true, text: n ? `Researched ${n} item${n === 1 ? '' : 's'}. Results are below and wait for your review.` : 'Nothing was due: the job may be paused, waiting to retry, or the daily limit is reached.' });
      void refresh();
    },
    onError: (e) => {
      fail(e);
      void refresh();
    },
  });

  const lim = jobs.data?.limits;
  const max = lim?.max_batch ?? 20;
  return (
    <section data-testid="discovery-jobs" className="space-y-3">
      <H1>Discovery jobs</H1>
      <p className="text-sm text-[var(--muted)]">
        A job asks the AI to propose topics, then researches each one: it reads official pages and quotes the sentence that shows each country qualifies. The server
        then checks every quote on the live page. Nothing is published automatically: every result waits here for your review.
      </p>
      {lim && (
        <p className="text-xs text-[var(--muted)]" data-testid="discovery-limits">
          Today: {lim.used_today} of {lim.daily} research items used · up to {lim.max_batch} topics per job · at most {lim.max_active} active jobs. Failed items retry
          after 1, 5 and 30 minutes, then stop.
        </p>
      )}
      <Msg m={msg} />
      <Card className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_7rem_auto] sm:items-end">
        <Labeled label="What kind of questions?">
          <input className={inputCls} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. membership of international organisations" data-testid="job-prompt" />
        </Labeled>
        <Labeled label="Category group">
          <select className={inputCls} value={group} onChange={(e) => setGroup(e.target.value)} data-testid="job-group">
            <option value="">Any</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Topics">
          <input className={inputCls} type="number" min={1} max={max} value={size} onChange={(e) => setSize(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} data-testid="job-size" />
        </Labeled>
        <Button onClick={() => create.mutate()} disabled={prompt.trim().length < 5 || create.isPending} data-testid="job-create">
          Start job
        </Button>
      </Card>
      {jobs.error ? (
        <ErrorBox error={jobs.error} onRetry={() => jobs.refetch()} />
      ) : (
        <ul className="space-y-2" data-testid="job-list">
          {(jobs.data?.jobs ?? []).map((j) => {
            const active = ['queued', 'running'].includes(j.status);
            return (
              <li key={j.id} className="rounded-xl bg-[var(--chip)] px-3 py-2 ring-1 ring-fg/10" data-testid={`job-${j.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setOpen(open === j.id ? null : j.id)} aria-expanded={open === j.id}>
                    <span className="font-semibold">{j.prompt}</span>
                    <span className="block text-xs text-[var(--muted)]">
                      {j.kind === 'single' ? 'Single question' : `Batch of ${j.batch_size}`}
                      {j.category_group ? ` · ${groups.find((g) => g.id === j.category_group)?.name ?? j.category_group}` : ''} · {j.items_done} done, {j.items_failed} failed of{' '}
                      {j.items_total} · started {new Date(j.created_at).toLocaleString()}
                    </span>
                  </button>
                  <Badge tone={TONE[j.status] ?? 'neutral'}>{j.status}</Badge>
                  {active && (
                    <Button size="sm" onClick={() => run.mutate(j.id)} disabled={run.isPending} data-testid="job-run">
                      {run.isPending && run.variables === j.id ? 'Researching…' : 'Run now'}
                    </Button>
                  )}
                  {active && (
                    <Button size="sm" variant="secondary" onClick={() => control.mutate({ id: j.id, action: 'pause' })} data-testid="job-pause">
                      Pause
                    </Button>
                  )}
                  {j.status === 'paused' && (
                    <Button size="sm" variant="secondary" onClick={() => control.mutate({ id: j.id, action: 'resume' })} data-testid="job-resume">
                      Resume
                    </Button>
                  )}
                  {(j.status === 'failed' || j.items_failed > 0) && j.status !== 'cancelled' && (
                    <Button size="sm" variant="secondary" onClick={() => control.mutate({ id: j.id, action: 'retry' })} data-testid="job-retry">
                      Retry failed
                    </Button>
                  )}
                  {(active || j.status === 'paused') && (
                    <Button size="sm" variant="ghost" onClick={() => control.mutate({ id: j.id, action: 'cancel' })} data-testid="job-cancel">
                      Cancel
                    </Button>
                  )}
                </div>
                {j.last_error && <p className="mt-1 text-xs text-[var(--danger)]">Last error: {j.last_error}</p>}
                {open === j.id && (
                  <ul className="mt-2 space-y-1 border-t border-fg/10 pt-2 text-sm" data-testid="job-items">
                    {j.items.map((i) => (
                      <li key={i.id} className="flex flex-wrap items-center gap-2">
                        <Badge tone={TONE[i.status] ?? 'neutral'}>{i.status}</Badge>
                        <span className="min-w-0 flex-1">{i.kind === 'propose' ? 'Propose topics' : i.topic}</span>
                        {i.attempts > 0 && <span className="text-xs text-[var(--muted)]">attempt {i.attempts}</span>}
                        {i.status === 'retrying' && i.next_attempt_at && <span className="text-xs text-[var(--muted)]">next try {new Date(i.next_attempt_at).toLocaleTimeString()}</span>}
                        {i.last_error && <span className="text-xs text-[var(--danger)]">{i.last_error}</span>}
                        {i.question_id && (
                          <Link className="text-sm font-semibold underline" to={`/admin/questions/review/${i.question_id}`}>
                            review result
                          </Link>
                        )}
                      </li>
                    ))}
                    {!j.items.length && <li className="text-[var(--muted)]">No items yet.</li>}
                  </ul>
                )}
              </li>
            );
          })}
          {jobs.data && !jobs.data.jobs.length && <li className="text-sm text-[var(--muted)]">No jobs yet.</li>}
        </ul>
      )}
    </section>
  );
}
