import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import { CONTINENT_GROUPS, type ContinentGroup } from '@/lib/engine/types';
import { select } from './adminApi';
import { supabase } from '@/lib/supabase';
import { fmtDate, H1, inputCls, Labeled, Msg, Stat, Table } from './common';
import { BATCH_STATUS_LABEL, BULK_TARGETS, DIFFICULTY_LABEL, LIBRARY_STATUS_LABEL, libraryApi, type Batch, type BatchSettings, type BulkTarget, type LedgerRow, type LibraryFilters, type LibraryStatus } from './libraryApi';
import { splitByWeights } from './splitByWeights';
import { categoryColorVar, CategoryChip, CONTINENT_SHORT, DifficultyBadge, libraryErr, LibraryStatusBadge, ModeTags, Progress } from './libraryUi';

export interface LibraryCategory {
  id: string;
  name: string;
  color: string | null;
  target_share: number | null;
  batch_target: number | null;
  sort_order: number;
  enabled?: boolean;
  description?: string;
}

/** The library categories (those with a batch target), in display order. Disabled ones stay for old questions. */
export function useLibraryCategories() {
  return useQuery({
    queryKey: ['admin', 'library-categories'],
    queryFn: () =>
      select<LibraryCategory[]>(
        supabase.from('question_categories').select('id, name, color, target_share, batch_target, sort_order, enabled, description').not('batch_target', 'is', null).order('sort_order'),
      ),
    staleTime: 5 * 60_000,
  });
}

export function useCategoryLookup() {
  const cats = useLibraryCategories();
  return useMemo(() => new Map((cats.data ?? []).map((c) => [c.id, c])), [cats.data]);
}

const batchName = (b: { batch_no: number; kind: string; part: number | null }) =>
  b.kind === 'initial' ? `First 600 · part ${b.part} of 6` : `Batch ${b.batch_no}`;

/* ------------------------------------------------------------------------------------------------ overview */

export function LibraryOverviewPage() {
  const q = useQuery({ queryKey: ['admin', 'library-overview'], queryFn: libraryApi.overview, refetchInterval: 30_000 });
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data!;
  const cats = o.by_category ?? [];
  const totalActive = cats.reduce((n, c) => n + c.active, 0);
  const t = o.final_pools.targets;
  const poolTone = (n: number, min: number) => (n >= min ? 'good' : 'warn');
  return (
    <div className="space-y-5" data-testid="library-overview">
      <H1 actions={<Link className="text-sm font-semibold text-[var(--primary)] underline" to="/admin/batches">Batches</Link>}>Question Library</H1>

      {!o.initial_published && (
        <Card className="space-y-2 p-4" data-testid="initial-progress">
          <p className="text-sm font-semibold">First 600 questions</p>
          <Progress value={o.initial_progress.verified} target={o.initial_progress.target} />
          <p className="text-sm text-[var(--muted)]">
            {o.initial_progress.verified} of {o.initial_progress.target} verified. They publish automatically, all at once, when every category in all six parts reaches its target
            and passes every check. Until then players see no questions.
          </p>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Published" value={o.published} />
        <Stat label="World eligible" value={o.by_mode.world} />
        <Stat label="Final pool (World)" value={o.final_pools.world} />
        <Stat label="Need attention" value={o.verification_failures} />
        <Stat label="Suspended / archived" value={o.suspended} />
        <Stat label="Discarded" value={o.discarded} />
      </div>

      {o.current_batch && (
        <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
          <p className="text-sm">
            <b>{batchName(o.current_batch)}</b> is {BATCH_STATUS_LABEL[o.current_batch.status].toLowerCase()}.
          </p>
          <Link className="text-sm font-semibold text-[var(--primary)] underline" to="/admin/batches">
            Open batches
          </Link>
        </Card>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Categories</h2>
        <Table head={['Category', 'Target share', 'Active', 'Share now', 'Ever published', 'Removed', 'Rejected or discarded']}>
          {cats.map((c) => (
            <tr key={c.category}>
              <td className="py-1.5 pr-3">
                <Link to={`/admin/library/questions?category=${c.category}`}>
                  <CategoryChip name={c.name} color={c.color} />
                </Link>
              </td>
              <td className="pr-3">{c.share}%</td>
              <td className="pr-3 font-semibold">{c.active}</td>
              <td className="w-40 pr-3">
                <div className="flex items-center gap-2">
                  <Progress value={c.active} target={Math.max(1, totalActive)} color={categoryColorVar(c.color)} />
                  <span className="w-10 text-right text-xs text-[var(--muted)]">{totalActive ? Math.round((c.active / totalActive) * 100) : 0}%</span>
                </div>
              </td>
              <td className="pr-3">{c.originally_published}</td>
              <td className="pr-3">{c.removed}</td>
              <td>{c.rejected_or_discarded}</td>
            </tr>
          ))}
        </Table>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-2 p-4">
          <h2 className="font-semibold">Difficulty (published)</h2>
          {[1, 2, 3, 4].map((d) => (
            <div key={d} className="flex items-center justify-between text-sm">
              <DifficultyBadge d={d} />
              <span className="font-semibold">{o.by_difficulty[d] ?? 0}</span>
            </div>
          ))}
        </Card>
        <Card className="space-y-2 p-4">
          <h2 className="font-semibold">Playable in (published)</h2>
          <Row label="World" value={o.by_mode.world} />
          {CONTINENT_GROUPS.map((c) => (
            <Row key={c} label={CONTINENT_SHORT[c]} value={o.by_mode.continents[c] ?? 0} />
          ))}
        </Card>
        <Card className="space-y-2 p-4" data-testid="final-pools">
          <h2 className="font-semibold">Final-round pools</h2>
          <Row label={`World (${t.world_min}–${t.world_max})`} value={<Badge tone={poolTone(o.final_pools.world, t.world_min)}>{o.final_pools.world}</Badge>} />
          {CONTINENT_GROUPS.map((c) => (
            <Row
              key={c}
              label={`${CONTINENT_SHORT[c]} (${t.continent_min}–${t.continent_max})`}
              value={<Badge tone={poolTone(o.final_pools.continents[c] ?? 0, t.continent_min)}>{o.final_pools.continents[c] ?? 0}</Badge>}
            />
          ))}
          <p className="text-xs text-[var(--muted)]">Ranges are minimum targets. The last round of a challenge only uses questions from its pool.</p>
        </Card>
      </div>

      <section className="space-y-2">
        <h2 className="font-semibold">Recent publications</h2>
        {o.recent_publications.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Nothing has been published yet.</p>
        ) : (
          <Table head={['Batch', 'Published', 'Questions']}>
            {o.recent_publications.map((p) => (
              <tr key={p.id}>
                <td className="py-1.5 pr-3">
                  <Link className="underline" to={`/admin/library/questions?batch=${p.id}`}>
                    {batchName(p)}
                  </Link>
                </td>
                <td className="pr-3">{fmtDate(p.published_at)}</td>
                <td>{p.count}</td>
              </tr>
            ))}
          </Table>
        )}
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-[var(--muted)]">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ batches */

const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function BatchesPage() {
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: ['admin', 'library-overview'], queryFn: libraryApi.overview });
  const q = useQuery({
    queryKey: ['admin', 'batches'],
    queryFn: libraryApi.batches,
    refetchInterval: (query) => ((query.state.data ?? []).some((b) => b.status === 'researching') ? 15_000 : false),
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [startKey, setStartKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState<Batch | null>(null);
  const [publishingNow, setPublishingNow] = useState<Batch | null>(null);
  const [cancelling, setCancelling] = useState<Batch | null>(null);
  const [reason, setReason] = useState('');
  if (q.isLoading || overview.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const batches = q.data ?? [];
  const initial = batches.filter((b) => b.kind === 'initial').sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
  const future = batches.filter((b) => b.kind === 'future');
  const active = future.find((b) => b.status === 'researching' || b.status === 'ready_for_review');
  const initialDone = overview.data?.initial_published ?? false;
  const startBlocked = !initialDone ? 'The first 600 questions must be published first.' : active ? `${batchName(active)} is still in progress.` : null;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      void qc.invalidateQueries({ queryKey: ['admin'] });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: libraryErr(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="batches-page">
      <H1
        actions={
          <Button onClick={() => setStartKey(newKey())} disabled={!!startBlocked} title={startBlocked ?? undefined} data-testid="generate-batch">
            Generate New Batch
          </Button>
        }
      >
        Batches
      </H1>
      {startBlocked && <p className="text-sm text-[var(--muted)]">{startBlocked} A new batch can start when no other batch is in progress.</p>}
      <Msg m={msg} />

      {active && (
        <BatchCard b={active} busy={busy} onCancel={() => setCancelling(active)} onPublish={() => setPublishing(active)} onPublishNow={() => setPublishingNow(active)} onResume={() => {}} />
      )}

      {initial.length > 0 && <InitialSummary parts={initial} />}

      {future
        .filter((b) => b !== active)
        .map((b) => (
          <BatchCard
            key={b.id}
            b={b}
            busy={busy}
            onCancel={() => setCancelling(b)}
            onPublish={() => setPublishing(b)}
            onPublishNow={() => setPublishingNow(b)}
            onResume={() => run(() => libraryApi.resumeBatch(b.id), `${batchName(b)} resumed.`)}
          />
        ))}
      {initial.map((b) => (
        <BatchCard key={b.id} b={b} busy={busy} collapsed onCancel={() => {}} onPublish={() => {}} onResume={() => run(() => libraryApi.resumeBatch(b.id), `${batchName(b)} resumed.`)} />
      ))}

      <NewBatchDialog
        open={!!startKey}
        busy={busy}
        onClose={() => setStartKey(null)}
        onStart={async (settings) => {
          const key = startKey!;
          if (await run(() => libraryApi.startBatchWithSettings(key, settings), `New batch of ${settings.count} questions started.`)) setStartKey(null);
        }}
      />

      <Dialog open={!!publishing} onOpenChange={(o) => !o && setPublishing(null)} title={`Approve & publish ${publishing ? batchName(publishing) : ''}?`} testId="publish-batch-dialog">
        <div className="space-y-3 text-sm">
          <p>All {publishing?.target_count ?? 100} verified questions go live together. Challenges generated from now on can use them. Existing challenges never change.</p>
          <p className="text-[var(--muted)]">If any question no longer passes its checks, nothing is published and you will see why.</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPublishing(null)}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              data-testid="confirm-publish-batch"
              onClick={async () => {
                const b = publishing!;
                if (await run(() => libraryApi.approvePublishBatch(b.id), `${batchName(b)} published.`)) setPublishing(null);
              }}
            >
              Approve &amp; Publish
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={!!publishingNow} onOpenChange={(o) => !o && setPublishingNow(null)} title={`Publish ${publishingNow ? batchName(publishingNow) : ''} now?`} testId="publish-now-dialog">
        <div className="space-y-3 text-sm">
          <p>
            The {publishingNow ? sum(publishingNow.ledger, 'verified') : 0} verified questions go live now. Questions still being researched, and any that no longer pass their checks,
            are left out, and the batch shrinks to what is published.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPublishingNow(null)}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              data-testid="confirm-publish-now"
              onClick={async () => {
                const b = publishingNow!;
                if (await run(() => libraryApi.publishBatchNow(b.id), `${batchName(b)} published.`)) setPublishingNow(null);
              }}
            >
              Publish now
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={!!cancelling} onOpenChange={(o) => !o && setCancelling(null)} title={`Cancel ${cancelling ? batchName(cancelling) : ''}?`}>
        <div className="space-y-3 text-sm">
          <p>Research stops. Questions already researched stay in the batch, and you can resume it later.</p>
          <Labeled label="Reason (optional)">
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Labeled>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelling(null)}>
              Keep going
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                const b = cancelling!;
                if (await run(() => libraryApi.cancelBatch(b.id, reason), `${batchName(b)} cancelled.`)) {
                  setCancelling(null);
                  setReason('');
                }
              }}
            >
              Cancel batch
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function BatchSettingsSummary({ s }: { s: BatchSettings }) {
  const diff = s.difficulty ?? {};
  const dTotal = Object.values(diff).reduce((n, v) => n + (Number(v) || 0), 0);
  return (
    <p className="text-xs text-[var(--muted)]">
      Settings: {s.count} questions
      {dTotal > 0 &&
        ` · difficulty ${[1, 2, 3, 4]
          .filter((d) => Number(diff[d]) > 0)
          .map((d) => `${DIFFICULTY_LABEL[d]} ${Math.round((Number(diff[d]) / dTotal) * 100)}%`)
          .join(', ')}`}
      {s.final_round_pct != null && ` · final-round share ${s.final_round_pct}%`}
      {s.notes && ` · notes: ${s.notes}`}
    </p>
  );
}

const SIZE_PRESETS = [50, 100, 200, 300];

/** Settings for the next batch: size, category mix (percent), difficulty mix, final-round share and notes. */
function NewBatchDialog({ open, busy, onClose, onStart }: { open: boolean; busy: boolean; onClose: () => void; onStart: (s: BatchSettings) => void }) {
  const cats = useLibraryCategories();
  const [count, setCount] = useState(100);
  const [weights, setWeights] = useState<Record<string, number> | null>(null);
  const [diff, setDiff] = useState<Record<string, number>>({ 1: 15, 2: 35, 3: 35, 4: 15 });
  const [finalPct, setFinalPct] = useState(50);
  const [notes, setNotes] = useState('');
  const list = (cats.data ?? []).filter((c) => c.enabled !== false);
  // Default mix = each category's fixed target share.
  const w = weights ?? Object.fromEntries(list.map((c) => [c.id, c.target_share ?? c.batch_target ?? 0]));
  const total = Object.values(w).reduce((n, v) => n + (Number(v) || 0), 0);
  const preview = useMemo(() => splitByWeights(count, w), [count, w]);
  const dTotal = Object.values(diff).reduce((n, v) => n + (Number(v) || 0), 0);
  const valid = count >= 10 && count <= 400 && total > 0 && dTotal > 0;
  const setW = (id: string, v: number) => setWeights({ ...w, [id]: Math.max(0, v) });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Generate the next batch" wide testId="generate-batch-dialog">
      <div className="space-y-4 text-sm">
        <p>
          Choose how many questions to make and how they are spread. Research runs in the background and the Batches page shows the count as it grows. Nothing reaches
          players until every question passes all 16 checks and you press Approve &amp; Publish.
        </p>
        <Labeled label="Number of questions (10 to 400)">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={`${inputCls} w-28`}
              type="number"
              min={10}
              max={400}
              value={count}
              onChange={(e) => setCount(Math.round(Number(e.target.value) || 0))}
              data-testid="batch-count"
            />
            {SIZE_PRESETS.map((n) => (
              <Button key={n} size="sm" variant={n === count ? 'primary' : 'secondary'} onClick={() => setCount(n)}>
                {n}
              </Button>
            ))}
          </div>
        </Labeled>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="font-semibold">Categories (% of the batch)</span>
            <span className="flex gap-2">
              <button type="button" className="text-xs underline" onClick={() => setWeights(null)}>
                Default mix
              </button>
              <button type="button" className="text-xs underline" onClick={() => setWeights(Object.fromEntries(list.map((c) => [c.id, 1])))}>
                Equal
              </button>
            </span>
          </div>
          <div className="grid gap-x-6 gap-y-1.5 md:grid-cols-2">
            {list.map((c) => (
              <label key={c.id} className="grid grid-cols-[minmax(0,1fr)_4.5rem_2.75rem] items-center gap-2" data-testid="batch-category-row">
                <span className="flex min-w-0 items-center gap-2 text-xs font-semibold leading-tight">
                  <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: categoryColorVar(c.color) }} />
                  <span className="min-w-0 break-words">{c.name}</span>
                </span>
                <span className="contents">
                  <input
                    className={`${inputCls} py-1`}
                    type="number"
                    min={0}
                    step={1}
                    value={w[c.id] ?? 0}
                    onChange={(e) => setW(c.id, Number(e.target.value) || 0)}
                    aria-label={`${c.name} percent`}
                  />
                  <span className="text-right text-xs text-[var(--muted)]">{preview[c.id] ?? 0} q.</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Weights add up to {Math.round(total * 10) / 10}
            {Math.round(total) !== 100 ? ' (they are scaled to 100%)' : '%'}. Question counts are rounded so they add up to exactly {count}.
          </p>
        </div>
        <div>
          <span className="font-semibold">Difficulty (% of the batch)</span>
          <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[1, 2, 3, 4].map((d) => (
              <Labeled key={d} label={DIFFICULTY_LABEL[d]}>
                <input
                  className={inputCls}
                  type="number"
                  min={0}
                  value={diff[d] ?? 0}
                  onChange={(e) => setDiff({ ...diff, [d]: Math.max(0, Number(e.target.value) || 0) })}
                />
              </Labeled>
            ))}
          </div>
        </div>
        <Labeled label={`Share that can be used as a final round: ${finalPct}%`}>
          <input type="range" min={0} max={100} step={5} value={finalPct} onChange={(e) => setFinalPct(Number(e.target.value))} className="w-full" />
        </Labeled>
        <Labeled label="Notes for research (optional)">
          <textarea
            className={inputCls}
            rows={3}
            maxLength={1000}
            value={notes}
            placeholder="For example: more questions about Africa, avoid sports medals"
            onChange={(e) => setNotes(e.target.value)}
          />
        </Labeled>
        <p className="text-xs text-[var(--muted)]">
          Research keeps to well-known topics and adds a short meaning for hard words. It never uses UNESCO listings, World Heritage sites, migratory-species range lists, submarine cables, UN M49 regions, Eurovision or public holidays, and never asks about a range of values or years or a "since/before a year" cut-off.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Not now
          </Button>
          <Button
            disabled={busy || !valid}
            data-testid="confirm-generate-batch"
            onClick={() =>
              onStart({
                count,
                categories: Object.fromEntries(Object.entries(w).filter(([, v]) => Number(v) > 0)),
                difficulty: diff,
                final_round_pct: finalPct,
                notes: notes.trim() || undefined,
              })
            }
          >
            Start generating
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

const sum = (rows: LedgerRow[], k: keyof LedgerRow) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
const batchTone = (s: string) => (s === 'published' ? 'good' : s === 'ready_for_review' ? 'accent' : s === 'researching' ? 'warn' : 'bad');

function InitialSummary({ parts }: { parts: Batch[] }) {
  const verified = parts.reduce((n, b) => n + sum(b.ledger, 'verified'), 0);
  const published = parts.every((b) => b.status === 'published');
  return (
    <Card className="space-y-2 p-4" data-testid="initial-summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">First 600 questions (6 parts)</p>
        <Badge tone={published ? 'good' : 'warn'}>{published ? 'Published' : `${verified} of 600 verified`}</Badge>
      </div>
      <Progress value={verified} target={600} />
      <p className="text-xs text-[var(--muted)]">Publishes automatically, all at once, when all six parts are complete.</p>
    </Card>
  );
}

function BatchCard({
  b,
  busy,
  collapsed,
  onCancel,
  onPublish,
  onPublishNow,
  onResume,
}: {
  b: Batch;
  busy: boolean;
  collapsed?: boolean;
  onCancel: () => void;
  onPublish: () => void;
  onPublishNow?: () => void;
  onResume: () => void;
}) {
  const [open, setOpen] = useState(!collapsed);
  const [showEvents, setShowEvents] = useState(false);
  const verified = sum(b.ledger, 'verified');
  const isActive = b.status === 'researching' || b.status === 'ready_for_review';
  return (
    <Card className="space-y-3 p-4" data-testid={`batch-${b.batch_no}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="flex items-center gap-2 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <span className="font-semibold">{batchName(b)}</span>
          <Badge tone={batchTone(b.status)}>{BATCH_STATUS_LABEL[b.status]}</Badge>
          <span className="text-xs text-[var(--muted)]">
            {verified}/{b.target_count} verified · started {fmtDate(b.created_at)}
            {b.created_by_email ? ` by ${b.created_by_email}` : ''}
            {b.published_at ? ` · published ${fmtDate(b.published_at)}` : ''}
          </span>
        </button>
        <div className="flex flex-wrap gap-2">
          <Link className="self-center text-sm text-[var(--primary)] underline" to={`/admin/library/questions?batch=${b.id}`}>
            Questions
          </Link>
          {b.kind === 'future' && b.status === 'ready_for_review' && (
            <Button size="sm" disabled={busy || !b.complete} onClick={onPublish} data-testid="approve-publish">
              Approve &amp; Publish
            </Button>
          )}
          {b.kind === 'future' && onPublishNow && verified >= 10 && b.status !== 'published' && !(b.status === 'ready_for_review' && b.complete) && (
            <Button size="sm" disabled={busy} onClick={onPublishNow} data-testid="publish-now">
              Publish now
            </Button>
          )}
          {b.kind === 'future' && isActive && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
          {(b.status === 'cancelled' || b.status === 'failed') && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={onResume}>
              Resume
            </Button>
          )}
        </div>
      </div>
      {b.cancel_reason && <p className="text-xs text-[var(--muted)]">Cancelled: {b.cancel_reason}</p>}
      <Progress value={verified} target={b.target_count} />
      {b.status === 'researching' && (
        <p className="text-sm" data-testid="batch-live-count">
          <b>{verified}</b> of {b.target_count} questions generated and verified so far
          {sum(b.ledger, 'in_research') > 0 ? `, ${sum(b.ledger, 'in_research')} more being checked` : ''}. Last activity {fmtDate(b.last_activity_at)}. This page refreshes
          itself.
        </p>
      )}
      {b.settings && b.kind === 'future' && <BatchSettingsSummary s={b.settings} />}
      {open && (
        <>
          <Table head={['Category', 'Target', 'Found', 'Researching', 'Verified', 'Rejected', 'Discarded', 'Remaining', 'Published']}>
            {b.ledger.map((r) => (
              <tr key={r.category}>
                <td className="py-1 pr-3">
                  <Link to={`/admin/library/questions?batch=${b.id}&category=${r.category}`}>
                    <CategoryChip name={r.name} color={r.color} />
                  </Link>
                </td>
                <td className="pr-3">{r.target}</td>
                <td className="pr-3">{r.discovered}</td>
                <td className="pr-3">{r.in_research}</td>
                <td className="pr-3 font-semibold" style={{ color: r.verified >= r.target ? 'var(--teal)' : undefined }}>
                  {r.verified}
                </td>
                <td className="pr-3">{r.rejected}</td>
                <td className="pr-3">{r.discarded}</td>
                <td className="pr-3">{r.remaining}</td>
                <td>{r.published}</td>
              </tr>
            ))}
            <tr className="border-t border-fg/15 font-semibold">
              <td className="py-1 pr-3">Total</td>
              {(['target', 'discovered', 'in_research', 'verified', 'rejected', 'discarded', 'remaining', 'published'] as const).map((k) => (
                <td key={k} className="pr-3">
                  {sum(b.ledger, k)}
                </td>
              ))}
            </tr>
          </Table>
          <button type="button" className="text-xs text-[var(--muted)] underline" onClick={() => setShowEvents((v) => !v)}>
            {showEvents ? 'Hide' : 'Show'} activity ({b.events.length})
          </button>
          {showEvents && (
            <ul className="space-y-1 text-xs">
              {b.events.map((e, i) => (
                <li key={i}>
                  <span className="text-[var(--muted)]">{new Date(e.at).toLocaleString('en-GB')}</span> · {e.action.replace(/_/g, ' ')}
                  {e.details && Object.keys(e.details).length > 0 && <span className="text-[var(--muted)]"> {JSON.stringify(e.details).slice(0, 160)}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------------------------------------ questions list */

const PAGE = 50;
const STATUS_FILTERS = ['published', 'ready', 'researching', 'needs_evidence', 'needs_clarification', 'verification_failed', 'duplicate', 'discovered', 'suspended', 'archived', 'discarded', 'rejected', 'draft'] as const;

/** Newly Added Questions: every library question, newest batch first, with search, filters and paging. */
export function NewlyAddedPage() {
  const cats = useLibraryCategories();
  const catMap = useCategoryLookup();
  const batches = useQuery({ queryKey: ['admin', 'batches'], queryFn: libraryApi.batches });
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) ?? '';
  const setP = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k !== 'page') n.delete('page');
    setSp(n, { replace: true });
  };
  const [text, setText] = useState(get('search'));
  const page = Math.max(0, Number(get('page')) || 0);
  const filters: LibraryFilters = {
    search: get('search') || undefined,
    category: get('category') || undefined,
    status: get('status') || undefined,
    difficulty: get('difficulty') || undefined,
    batch: get('batch') || undefined,
    mode: get('mode') || undefined,
    final: get('final') === '1' || undefined,
    explained: get('explained') || undefined,
  };
  const q = useQuery({ queryKey: ['admin', 'library-questions', filters, page], queryFn: () => libraryApi.questions(filters, PAGE, page * PAGE) });
  const total = q.data?.total ?? 0;
  const qc = useQueryClient();
  // Selected questions and their status, so actions can be checked against each status.
  const [picked, setPicked] = useState<Map<string, LibraryStatus>>(new Map());
  const [unpublishing, setUnpublishing] = useState(false);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [target, setTarget] = useState<BulkTarget | ''>('');
  const [changing, setChanging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteWord, setDeleteWord] = useState('');
  const filterKey = JSON.stringify(filters);
  useEffect(() => setPicked(new Map()), [filterKey]);
  const rows = q.data?.rows ?? [];
  const pageIds = rows.map((r) => r.id);
  const allPicked = pageIds.length > 0 && pageIds.every((id) => picked.has(id));
  const allMatchingPicked = total > 0 && picked.size >= total;
  const toggle = (id: string, status: LibraryStatus) =>
    setPicked((cur) => {
      const n = new Map(cur);
      if (n.has(id)) n.delete(id);
      else n.set(id, status);
      return n;
    });
  const togglePage = () =>
    setPicked((cur) => {
      const n = new Map(cur);
      if (allPicked) pageIds.forEach((id) => n.delete(id));
      else rows.forEach((r) => n.set(r.id, r.status));
      return n;
    });
  const selectAllMatching = async () => {
    setBulkBusy(true);
    try {
      const all = await libraryApi.questionIds(filters);
      setPicked(new Map(all.map((r) => [r.id, r.status])));
      setBulkMsg(null);
    } catch (e) {
      setBulkMsg({ ok: false, text: libraryErr(e) });
    } finally {
      setBulkBusy(false);
    }
  };
  const pickedWith = (statuses: LibraryStatus[]) => [...picked].filter(([, st]) => statuses.includes(st)).map(([id]) => id);
  const canUnpublish = pickedWith(['published']).length;
  const canRestore = pickedWith(['suspended', 'archived']).length;
  const targetDef = BULK_TARGETS.find((t) => t.value === target);
  const targetIds = targetDef ? pickedWith(targetDef.from) : [];
  const bulk = async (fn: () => Promise<{ done: number; errors: { id: string; error: string }[] }>, verb: string) => {
    setBulkBusy(true);
    try {
      const r = await fn();
      setBulkMsg({ ok: r.errors.length === 0, text: `${r.done} question${r.done === 1 ? '' : 's'} ${verb}.${r.errors.length ? ` ${r.errors.length} could not be changed (${libraryErr(r.errors[0].error)}).` : ''}` });
      setPicked(new Map());
      void qc.invalidateQueries({ queryKey: ['admin'] });
      return true;
    } catch (e) {
      setBulkMsg({ ok: false, text: libraryErr(e) });
      return false;
    } finally {
      setBulkBusy(false);
    }
  };
  return (
    <div className="space-y-4" data-testid="library-questions">
      <H1>Newly Added Questions</H1>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <form
          className="sm:col-span-2"
          onSubmit={(e) => {
            e.preventDefault();
            setP('search', text.trim());
          }}
        >
          <input className={inputCls} placeholder="Search question text, then press Enter" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search" />
        </form>
        <select className={inputCls} value={get('category')} onChange={(e) => setP('category', e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {(cats.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className={inputCls} value={get('status')} onChange={(e) => setP('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>
              {LIBRARY_STATUS_LABEL[s]}
            </option>
          ))}
          <option value="rework">Rework review (taken off in the clean-up)</option>
        </select>
        <select className={inputCls} value={get('difficulty')} onChange={(e) => setP('difficulty', e.target.value)} aria-label="Difficulty">
          <option value="">Any difficulty</option>
          {[1, 2, 3, 4].map((d) => (
            <option key={d} value={d}>
              {DIFFICULTY_LABEL[d]}
            </option>
          ))}
        </select>
        <select className={inputCls} value={get('batch')} onChange={(e) => setP('batch', e.target.value)} aria-label="Batch">
          <option value="">Any batch</option>
          {(batches.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {batchName(b)}
            </option>
          ))}
        </select>
        <select className={inputCls} value={get('mode')} onChange={(e) => setP('mode', e.target.value)} aria-label="Mode">
          <option value="">Any mode</option>
          <option value="world">World</option>
          {CONTINENT_GROUPS.map((c: ContinentGroup) => (
            <option key={c} value={c}>
              {CONTINENT_SHORT[c]}
            </option>
          ))}
        </select>
        <select className={inputCls} value={get('explained')} onChange={(e) => setP('explained', e.target.value)} aria-label="Explanations" data-testid="explained-filter">
          <option value="">Any explanations</option>
          <option value="yes">Has an explained word</option>
          <option value="no">No explained word</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={get('final') === '1'} onChange={(e) => setP('final', e.target.checked ? '1' : '')} />
          Final-round pool only
        </label>
      </div>
      {q.isLoading ? (
        <PageSpinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <p className="text-sm text-[var(--muted)]">
            {total} question{total === 1 ? '' : 's'}
            {total > PAGE ? ` · page ${page + 1} of ${Math.ceil(total / PAGE)}` : ''}
          </p>
          <div className="flex flex-wrap items-center gap-2" data-testid="bulk-bar">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allPicked} onChange={togglePage} aria-label="Select all on this page" />
              Select all on this page
            </label>
            {total > pageIds.length && !allMatchingPicked && (
              <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => void selectAllMatching()} data-testid="select-all-matching">
                Select all {Math.min(total, 2000)}
                {filters.status === 'rework' ? ' rework review' : filters.status ? ` ${LIBRARY_STATUS_LABEL[filters.status as LibraryStatus]?.toLowerCase() ?? ''}` : ''} questions
              </Button>
            )}
            {picked.size > 0 && (
              <>
                <span className="text-sm font-semibold">{picked.size} selected</span>
                <button type="button" className="text-sm underline" onClick={() => setPicked(new Map())}>
                  Clear
                </button>
              </>
            )}
            <Button size="sm" variant="secondary" disabled={bulkBusy || canUnpublish === 0} onClick={() => setUnpublishing(true)} data-testid="bulk-unpublish">
              Unpublish selected{canUnpublish ? ` (${canUnpublish})` : ''}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={bulkBusy || canRestore === 0}
              onClick={() => bulk(() => libraryApi.bulkSetStatus(pickedWith(['suspended', 'archived']), 'published', ''), 'restored to play')}
              data-testid="bulk-restore"
            >
              Restore selected{canRestore ? ` (${canRestore})` : ''}
            </Button>
            <select className={`${inputCls} w-auto`} value={target} onChange={(e) => setTarget(e.target.value as BulkTarget | '')} aria-label="Change status to" data-testid="bulk-target">
              <option value="">Change status to…</option>
              {BULK_TARGETS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <Button size="sm" variant="secondary" disabled={bulkBusy || !targetDef || targetIds.length === 0} onClick={() => setChanging(true)} data-testid="bulk-apply">
              Apply{targetDef && picked.size ? ` (${targetIds.length})` : ''}
            </Button>
            <Button size="sm" variant="danger" disabled={bulkBusy || picked.size === 0} onClick={() => setDeleting(true)} data-testid="bulk-delete">
              Delete permanently{picked.size ? ` (${picked.size})` : ''}
            </Button>
          </div>
          <Msg m={bulkMsg} />
          <Table head={['', 'Question', 'Category', 'Difficulty', 'Status', 'Matches', 'Modes', 'Batch', 'Added']}>
            {rows.map((r) => {
              const c = catMap.get(r.category_id);
              return (
                <tr key={r.id} className="align-top">
                  <td className="py-1.5 pr-2">
                    <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id, r.status)} aria-label="Select question" />
                  </td>
                  <td className="min-w-[260px] max-w-md py-1.5 pr-3">
                    <Link className="hover:underline" to={`/admin/library/questions/${r.id}`}>
                      {r.statement}
                    </Link>
                    {!r.checks_passed && r.status !== 'discarded' && <span className="ml-1 text-xs text-[var(--danger)]">· checks failing</span>}
                    {r.removed_reason && r.status !== 'published' && (
                      <div className="text-xs text-[var(--muted)]" data-testid="row-removed-reason">
                        Why: {r.removed_reason.replace(/^rework: /, '')}
                      </div>
                    )}
                    {(r.glossary?.length ?? 0) > 0 && (
                      <div className="text-xs text-[var(--muted)]" data-testid="row-explained">
                        Explained: {r.glossary!.map((g) => g.term).join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="pr-3">
                    <CategoryChip name={c?.name ?? r.category_id} color={c?.color} />
                  </td>
                  <td className="pr-3">
                    <DifficultyBadge d={r.difficulty} />
                  </td>
                  <td className="whitespace-nowrap pr-3">
                    <LibraryStatusBadge s={r.status} />
                  </td>
                  <td className="pr-3">{r.matching_count}</td>
                  <td className="pr-3">
                    <ModeTags world={r.world_eligible} continents={r.eligible_continents ?? []} finalWorld={r.final_world} finalContinents={r.final_continents ?? []} />
                  </td>
                  <td className="whitespace-nowrap pr-3 text-xs">{r.batch_no ? batchName({ batch_no: r.batch_no, kind: r.batch_kind ?? 'future', part: r.batch_part }) : '—'}</td>
                  <td className="whitespace-nowrap text-xs">{fmtDate(r.first_published_at ?? r.updated_at)}</td>
                </tr>
              );
            })}
          </Table>
          {total > PAGE && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setP('page', String(page - 1))}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setP('page', String(page + 1))}>
                Next
              </Button>
            </div>
          )}
        </>
      )}
      <Dialog open={unpublishing} onOpenChange={(o) => !o && setUnpublishing(false)} title={`Unpublish ${canUnpublish} question${canUnpublish === 1 ? '' : 's'}?`}>
        <div className="space-y-3 text-sm">
          <p>They leave new challenges straight away. Challenges that already use them keep their frozen copy. You can restore them later.</p>
          <Labeled label="Reason (required)">
            <input className={inputCls} value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} maxLength={500} />
          </Labeled>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setUnpublishing(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={bulkBusy || !bulkReason.trim()}
              data-testid="confirm-bulk-unpublish"
              onClick={async () => {
                const ids = pickedWith(['published']);
                if (await bulk(() => libraryApi.bulkSetStatus(ids, 'suspended', bulkReason.trim()), 'unpublished')) {
                  setUnpublishing(false);
                  setBulkReason('');
                }
              }}
            >
              Unpublish
            </Button>
          </div>
        </div>
      </Dialog>
      <Dialog open={changing} onOpenChange={(o) => !o && setChanging(false)} title={`${targetDef?.label ?? 'Change status'}: ${targetIds.length} question${targetIds.length === 1 ? '' : 's'}`}>
        <div className="space-y-3 text-sm">
          <p>{targetDef?.help}</p>
          {picked.size > targetIds.length && (
            <p className="text-[var(--muted)]">
              {picked.size - targetIds.length} selected question{picked.size - targetIds.length === 1 ? ' is' : 's are'} in a status that cannot move there and will be left as they are.
            </p>
          )}
          {targetDef?.needsReason && (
            <Labeled label="Reason (required)">
              <input className={inputCls} value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} maxLength={500} />
            </Labeled>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setChanging(false)}>
              Cancel
            </Button>
            <Button
              disabled={bulkBusy || !targetDef || (targetDef.needsReason && !bulkReason.trim())}
              data-testid="confirm-bulk-apply"
              onClick={async () => {
                if (!targetDef) return;
                if (await bulk(() => libraryApi.bulkSetStatus(targetIds, targetDef.value, bulkReason.trim()), `moved to ${targetDef.label.toLowerCase()}`)) {
                  setChanging(false);
                  setBulkReason('');
                  setTarget('');
                }
              }}
            >
              Apply
            </Button>
          </div>
        </div>
      </Dialog>
      <Dialog open={deleting} onOpenChange={(o) => !o && setDeleting(false)} title={`Delete ${picked.size} question${picked.size === 1 ? '' : 's'} permanently?`}>
        <div className="space-y-3 text-sm">
          <p>
            They are removed from the database for good, with their sources, checks and history. <b>This cannot be undone.</b> Questions that were used in a
            challenge cannot be deleted; unpublish those instead.
          </p>
          <Labeled label="Type DELETE to confirm">
            <input className={inputCls} value={deleteWord} onChange={(e) => setDeleteWord(e.target.value)} data-testid="delete-confirm-word" />
          </Labeled>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={bulkBusy || deleteWord.trim() !== 'DELETE'}
              data-testid="confirm-bulk-delete"
              onClick={async () => {
                if (await bulk(() => libraryApi.deleteQuestions([...picked.keys()]), 'deleted permanently')) {
                  setDeleting(false);
                  setDeleteWord('');
                }
              }}
            >
              Delete permanently
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
