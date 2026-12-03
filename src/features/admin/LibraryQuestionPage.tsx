import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { CONTINENT_GROUPS, type ContinentGroup } from '@/lib/engine/types';
import { fmtDate, inputCls, Labeled, Msg } from './common';
import { CountrySelector } from './CountrySelector';
import { GlossaryText } from '@/features/game/GlossaryText';
import { CHECK_LABEL, DIFFICULTY_LABEL, libraryApi, type GlossaryEntry, type LibraryEdit, type LibraryQuestion } from './libraryApi';
import { CategoryChip, CONTINENT_SHORT, DifficultyBadge, libraryErr, LibraryStatusBadge, ModeTags } from './libraryUi';
import { useCategoryLookup, useLibraryCategories } from './LibraryPages';

const RESULT_TONE: Record<string, 'good' | 'bad' | 'warn' | 'neutral'> = { found: 'good', not_found: 'bad', unreachable: 'warn', not_checked: 'neutral' };
const RESULT_LABEL: Record<string, string> = { found: 'Checked: found', not_found: 'Checked: not found', unreachable: 'Page unreachable', not_checked: 'Not checked' };
const STANCE_LABEL: Record<string, string> = { supports: 'Supports', lists_all: 'Complete list', contradicts: 'Contradicts', excludes: 'Excludes', context: 'Context' };

type Pending = { kind: 'discard' | 'suspend' | 'archive' } | null;

/** One library question: its answer set, evidence, the 16 checks, versions and history, with lifecycle actions. */
export function LibraryQuestionPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const catMap = useCategoryLookup();
  const q = useQuery({ queryKey: ['admin', 'library-question', id], queryFn: () => libraryApi.question(id) });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState(false);
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const x = q.data!;
  const cat = catMap.get(x.category_id);
  const latestRev = x.checks.reduce((m, c) => Math.max(m, c.revision), 0);
  const checks = x.checks.filter((c) => c.revision === latestRev);
  const allPass = checks.length > 0 && checks.every((c) => c.passed) && latestRev === x.revision;
  const wasPublished = !!x.first_published_at;
  const s = x.status;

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
    <div className="space-y-5" data-testid="library-question">
      <Link to="/admin/library/questions" className="text-sm text-[var(--muted)] underline">
        ← All questions
      </Link>
      <div className="space-y-2">
        <h2 className="text-xl font-extrabold" data-testid="admin-statement">
          <GlossaryText text={x.statement} glossary={x.glossary} />
        </h2>
        <p className="text-sm" data-testid="explained-status">
          {(x.glossary?.length ?? 0) > 0 ? (
            <>
              <b>Explanation:</b> yes, for {x.glossary!.map((g) => `"${g.term}"`).join(', ')}. Tap the underlined word to see what players see.
            </>
          ) : (
            <span className="text-[var(--muted)]">
              <b>Explanation:</b> none. Add one below only if a word needs explaining.
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <CategoryChip name={cat?.name ?? x.category_id} color={cat?.color} />
          <DifficultyBadge d={x.difficulty} />
          <LibraryStatusBadge s={s} />
          <span className="text-xs text-[var(--muted)]">
            Revision {x.revision}
            {x.current_version ? ` · live version ${x.current_version}` : ''}
            {x.batch ? ` · ${x.batch.kind === 'initial' ? `First 600, part ${x.batch.part}` : `Batch ${x.batch.batch_no}`}` : ''}
          </span>
        </div>
        <ModeTags world={x.world_eligible} continents={x.eligible_continents ?? []} finalWorld={x.final_world} finalContinents={x.final_continents ?? []} />
        {x.removed_reason && (
          <p className="text-sm text-[var(--muted)]">
            Removed {fmtDate(x.removed_at)}: {x.removed_reason}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2" data-testid="question-actions">
        {!['discarded', 'archived'].includes(s) && (
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={busy}>
            Edit
          </Button>
        )}
        {!['discarded', 'archived', 'suspended'].includes(s) && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => libraryApi.verifySources(x.id), 'Sources checked again.')}>
            Re-check sources
          </Button>
        )}
        {!['discarded', 'archived'].includes(s) && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => libraryApi.recheck(x.id), 'Checks run again.')}>
            Re-run checks
          </Button>
        )}
        {wasPublished && !['published', 'suspended', 'archived', 'discarded'].includes(s) && (
          <Button size="sm" disabled={busy || !allPass} title={allPass ? undefined : 'Every check must pass first.'} onClick={() => run(() => libraryApi.republish(x.id), 'Published as a new version.')}>
            Republish
          </Button>
        )}
        {s === 'published' && (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setPending({ kind: 'suspend' })} data-testid="unpublish">
              Unpublish
            </Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => setPending({ kind: 'archive' })}>
              Archive
            </Button>
          </>
        )}
        {(s === 'suspended' || s === 'archived') && (
          <Button size="sm" disabled={busy} onClick={() => run(() => libraryApi.restore(x.id), 'Restored to play.')}>
            Restore
          </Button>
        )}
        {!wasPublished && s !== 'discarded' && (
          <Button size="sm" variant="danger" disabled={busy} onClick={() => setPending({ kind: 'discard' })}>
            Discard
          </Button>
        )}
      </div>
      <Msg m={msg} />

      <GlossaryCard q={x} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-2 p-4">
          <h3 className="font-semibold">Answer set ({x.explicit_country_ids.length})</h3>
          <p className="text-sm">{x.explicit_country_ids.map((c) => countryName(c, 'en')).join(', ') || '—'}</p>
          {x.uncertain_country_ids?.length > 0 && <p className="text-xs text-[var(--muted)]">Uncertain: {x.uncertain_country_ids.map((c) => countryName(c, 'en')).join(', ')}</p>}
          <Field label="Definition" v={x.definition} />
          <Field label="Counts" v={x.inclusion_criteria} />
          <Field label="Does not count" v={x.exclusion_criteria} />
          <Field label="Explanation" v={x.explanation} />
          {x.data_reference_year && <Field label="Data year" v={String(x.data_reference_year)} />}
        </Card>
        <Card className="space-y-2 p-4" data-testid="question-checks">
          <h3 className="flex items-center gap-2 font-semibold">
            Quality checks
            <Badge tone={allPass ? 'good' : 'warn'}>{allPass ? 'All 16 pass' : `${checks.filter((c) => c.passed).length} of 16 pass`}</Badge>
          </h3>
          {latestRev !== x.revision && <p className="text-xs text-[var(--muted)]">Edited since the last check run. Run the checks again.</p>}
          <ul className="space-y-1 text-sm">
            {checks.map((c) => (
              <li key={c.code} className="flex gap-2">
                <span aria-hidden className={c.passed ? 'text-[var(--teal)]' : 'text-[var(--danger)]'}>
                  {c.passed ? '✓' : '✕'}
                </span>
                <span>
                  {CHECK_LABEL[c.code] ?? c.code}
                  {!c.passed && c.detail && <span className="block text-xs text-[var(--muted)]">{c.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="space-y-2 p-4">
        <h3 className="font-semibold">Evidence</h3>
        {x.evidence.filter((e) => !e.deleted_at).length === 0 && <p className="text-sm text-[var(--muted)]">No evidence yet.</p>}
        <ul className="space-y-3">
          {x.evidence
            .filter((e) => !e.deleted_at)
            .map((e) => (
              <li key={e.id} className="space-y-1 rounded-lg border border-fg/10 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <a className="font-semibold underline" href={e.source_url} target="_blank" rel="noreferrer noopener">
                    {e.source_name}
                  </a>
                  <Badge>{STANCE_LABEL[e.stance] ?? e.stance}</Badge>
                  {e.role === 'verification' && <Badge tone={RESULT_TONE[e.check_result] ?? 'neutral'}>{RESULT_LABEL[e.check_result] ?? e.check_result}</Badge>}
                  {e.role && e.role !== 'verification' && <Badge>{e.role}</Badge>}
                </div>
                {e.excerpt && <blockquote className="border-l-2 border-fg/20 pl-2 text-[var(--muted)]">“{e.excerpt}”</blockquote>}
                {e.country_ids.length > 0 && <p className="text-xs">Countries: {e.country_ids.map((c) => countryName(c, 'en')).join(', ')}</p>}
                {e.notes && <p className="text-xs text-[var(--muted)]">{e.notes}</p>}
              </li>
            ))}
        </ul>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-2 p-4">
          <h3 className="font-semibold">Published versions</h3>
          {x.versions.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Not published yet.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {x.versions.map((v) => (
                <li key={v.version}>
                  <b>v{v.version}</b> · {fmtDate(v.published_at)} · {v.matching.length} countries
                  {v.statement !== x.statement && <span className="block text-xs text-[var(--muted)]">{v.statement}</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-[var(--muted)]">Challenges keep the exact version they were made with, even after edits.</p>
        </Card>
        <Card className="space-y-2 p-4">
          <h3 className="font-semibold">History</h3>
          <ul className="max-h-72 space-y-1 overflow-y-auto text-xs">
            {x.events.map((e, i) => (
              <li key={i}>
                <span className="text-[var(--muted)]">{new Date(e.at).toLocaleString('en-GB')}</span> · {e.action.replace(/_/g, ' ')}
                {e.actor ? ` · ${e.actor}` : ''}
                {typeof e.details?.reason === 'string' && e.details.reason ? <span className="text-[var(--muted)]"> · {e.details.reason}</span> : null}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Dialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.kind === 'discard' ? 'Discard this question?' : pending?.kind === 'archive' ? 'Archive this question?' : 'Unpublish this question?'}
      >
        <div className="space-y-3 text-sm">
          <p>
            {pending?.kind === 'discard'
              ? 'It will not be published. Its batch reopens one slot in the same category so research can find a replacement.'
              : 'It leaves new challenges straight away. Challenges that already use it keep their frozen copy. You can restore it later.'}
          </p>
          <Labeled label={pending?.kind === 'discard' ? 'Reason (optional)' : 'Reason (required)'}>
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Labeled>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={busy || (pending?.kind !== 'discard' && !reason.trim())}
              onClick={async () => {
                const k = pending!.kind;
                const ok = await run(
                  () => (k === 'discard' ? libraryApi.discard(x.id, reason) : libraryApi.suspend(x.id, reason, k === 'archive')),
                  k === 'discard' ? 'Discarded. A replacement will be researched.' : k === 'archive' ? 'Archived.' : 'Unpublished. Restore brings it back.',
                );
                if (ok) {
                  setPending(null);
                  setReason('');
                }
              }}
            >
              {pending?.kind === 'discard' ? 'Discard' : pending?.kind === 'archive' ? 'Archive' : 'Unpublish'}
            </Button>
          </div>
        </div>
      </Dialog>

      {editing && (
        <EditDialog
          q={x}
          busy={busy}
          onClose={() => setEditing(false)}
          onSave={async (d) => {
            if (await run(() => libraryApi.edit(x.id, d), wasPublished ? 'Saved. Republish once every check passes.' : 'Saved and checked again.')) setEditing(false);
          }}
        />
      )}
    </div>
  );
}

function Field({ label, v }: { label: string; v: string | null | undefined }) {
  if (!v) return null;
  return (
    <p className="text-sm">
      <span className="text-xs font-semibold text-[var(--muted)]">{label}: </span>
      {v}
    </p>
  );
}

function EditDialog({ q, busy, onClose, onSave }: { q: LibraryQuestion; busy: boolean; onClose: () => void; onSave: (d: LibraryEdit) => void }) {
  const cats = useLibraryCategories();
  const [d, setD] = useState<Required<LibraryEdit>>({
    statement: q.statement,
    definition: q.definition ?? '',
    inclusion_criteria: q.inclusion_criteria ?? '',
    exclusion_criteria: q.exclusion_criteria ?? '',
    explanation: q.explanation ?? '',
    difficulty: q.difficulty,
    category_id: q.category_id,
    explicit_country_ids: q.explicit_country_ids,
    final_world: q.final_world,
    final_continents: q.final_continents ?? [],
  });
  const set = <K extends keyof LibraryEdit>(k: K, v: Required<LibraryEdit>[K]) => setD((p) => ({ ...p, [k]: v }));
  const toggleCont = (c: ContinentGroup) => set('final_continents', d.final_continents.includes(c) ? d.final_continents.filter((x) => x !== c) : [...d.final_continents, c]);
  const changed = (Object.keys(d) as (keyof LibraryEdit)[]).filter((k) => JSON.stringify(d[k]) !== JSON.stringify((q as unknown as Record<string, unknown>)[k] ?? (Array.isArray(d[k]) ? [] : '')));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Edit question" wide>
      <div className="space-y-3 text-sm">
        {q.status === 'published' && (
          <p className="rounded-lg bg-[var(--gold)]/15 px-3 py-2">Saving takes this question out of new challenges until every check passes again and you republish it.</p>
        )}
        <Labeled label="Question">
          <input className={inputCls} value={d.statement} maxLength={220} onChange={(e) => set('statement', e.target.value)} />
        </Labeled>
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="Category">
            <select className={inputCls} value={d.category_id} onChange={(e) => set('category_id', e.target.value)}>
              {(cats.data ?? []).filter((c) => c.enabled || c.id === d.category_id).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Difficulty">
            <select className={inputCls} value={d.difficulty} onChange={(e) => set('difficulty', Number(e.target.value))}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} · {DIFFICULTY_LABEL[n]}
                </option>
              ))}
            </select>
          </Labeled>
        </div>
        <Labeled label="Definition">
          <textarea className={inputCls} rows={2} value={d.definition} onChange={(e) => set('definition', e.target.value)} />
        </Labeled>
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="Counts">
            <textarea className={inputCls} rows={2} value={d.inclusion_criteria} onChange={(e) => set('inclusion_criteria', e.target.value)} />
          </Labeled>
          <Labeled label="Does not count">
            <textarea className={inputCls} rows={2} value={d.exclusion_criteria} onChange={(e) => set('exclusion_criteria', e.target.value)} />
          </Labeled>
        </div>
        <Labeled label="Explanation shown after the round">
          <textarea className={inputCls} rows={2} value={d.explanation} onChange={(e) => set('explanation', e.target.value)} />
        </Labeled>
        <CountrySelector label="Answer set" value={d.explicit_country_ids} onChange={(v) => set('explicit_country_ids', v)} />
        {JSON.stringify(d.explicit_country_ids) !== JSON.stringify(q.explicit_country_ids) && (
          <p className="text-xs text-[var(--muted)]">A changed answer set needs new evidence that names every country before it can pass.</p>
        )}
        <fieldset className="space-y-1">
          <legend className="text-xs font-semibold text-[var(--muted)]">Final-round pools</legend>
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={d.final_world} onChange={(e) => set('final_world', e.target.checked)} /> World
            </label>
            {CONTINENT_GROUPS.map((c) => (
              <label key={c} className="flex items-center gap-1">
                <input type="checkbox" checked={d.final_continents.includes(c)} onChange={() => toggleCont(c)} /> {CONTINENT_SHORT[c]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || changed.length === 0 || !d.statement.trim()}
            onClick={() => onSave(Object.fromEntries(changed.map((k) => [k, d[k]])) as LibraryEdit)}
          >
            Save changes
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Hard words or phrases in the statement, each with a one-sentence meaning. Players see them underlined. */
function GlossaryCard({ q }: { q: LibraryQuestion }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<GlossaryEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const list = rows ?? q.glossary ?? [];
  const missing = list.filter((g) => g.term.trim() && !q.statement.toLowerCase().includes(g.term.trim().toLowerCase()));
  const save = async () => {
    setBusy(true);
    try {
      const saved = await libraryApi.setGlossary(q.id, list.filter((g) => g.term.trim() && g.meaning.trim()));
      setMsg({ ok: true, text: `Saved ${saved.length} term${saved.length === 1 ? '' : 's'}. Players see the change straight away.` });
      setRows(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'library-question', q.id] });
    } catch (e) {
      setMsg({ ok: false, text: libraryErr(e) });
    } finally {
      setBusy(false);
    }
  };
  const edit = (i: number, k: keyof GlossaryEntry, v: string) => setRows(list.map((g, j) => (j === i ? { ...g, [k]: v } : g)));
  return (
    <Card className="space-y-2 p-4" data-testid="glossary-card">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Explained words ({list.length})</h3>
        <Button size="sm" variant="secondary" disabled={list.length >= 5} onClick={() => setRows([...list, { term: '', meaning: '' }])}>
          Add word
        </Button>
      </div>
      <p className="text-xs text-[var(--muted)]">Underlined in the question for players. Tapping one shows its meaning. Changing these does not need republishing.</p>
      {list.length === 0 && <p className="text-sm text-[var(--muted)]">No explained words.</p>}
      {list.map((g, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[180px_1fr_auto]">
          <input className={inputCls} value={g.term} maxLength={60} placeholder="Word or phrase" onChange={(e) => edit(i, 'term', e.target.value)} aria-label="Word or phrase" />
          <input className={inputCls} value={g.meaning} maxLength={240} placeholder="One-sentence meaning" onChange={(e) => edit(i, 'meaning', e.target.value)} aria-label="Meaning" />
          <Button size="sm" variant="ghost" onClick={() => setRows(list.filter((_, j) => j !== i))}>
            Remove
          </Button>
        </div>
      ))}
      {missing.length > 0 && <p className="text-xs text-[var(--danger)]">Not found in the question text, so players will not see it: {missing.map((g) => `"${g.term}"`).join(', ')}</p>}
      {rows && (
        <div className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={save}>
            Save words
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setRows(null)}>
            Undo changes
          </Button>
        </div>
      )}
      <Msg m={msg} />
    </Card>
  );
}
