import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { Flag } from '@/components/Flag';
import { BY_ID, PLAYABLE } from '@/features/countries/registry';
import { CONTINENT_GROUPS, type ContinentGroup } from '@/lib/engine/types';
import { adminApi, SOURCE_TYPES, STATUS_HELP, STATUS_LABEL, statusTone, type Evidence, type QuestionStatus } from './adminApi';
import { CountrySelector } from './CountrySelector';
import { GlossaryText } from '@/features/game/GlossaryText';
import { errText, fmtDate, inputCls, Labeled, Msg } from './common';

const CONTINENT_LABEL: Record<ContinentGroup, string> = { asia: 'Asia', europe: 'Europe', africa: 'Africa', americas_oceania: 'Americas & Oceania' };

/** Human text for server readiness / validation codes. */
export const ISSUE_TEXT: Record<string, string> = {
  completeness_not_confirmed: 'Completeness is not confirmed: every country in scope must be checked as match or no match.',
  countries_need_investigation: 'Some countries are flagged as uncertain. Resolve them before verifying.',
  evidence_missing: 'Add at least one piece of evidence (a source with the countries it supports).',
  verification_method_missing: 'Describe how the answer set was verified.',
  answer_not_confirmed_complete: 'The answer set is not confirmed complete.',
  reference_period_missing: 'Add a reference date or period.',
  definition_unclear: 'The definition is too short to be unambiguous (at least 20 characters).',
  source_missing: 'Add a source name.',
  source_url_invalid: 'Add a valid https source URL.',
  statement_too_short: 'The statement is too short.',
  statement_empty: 'The statement is empty.',
  name_based: 'Questions about letters or spelling of names are not allowed.',
  category_invalid: 'Pick a valid category.',
  answer_empty: 'No playable country matches.',
  answer_all: 'Every playable country matches, so it cannot eliminate fairly.',
  leakage_high: 'High leakage risk: the question gives away too much.',
  fixture_not_publishable: 'Test fixtures can never be published.',
  country_duplicate: 'A country is listed twice.',
  country_unknown: 'An unknown country id is listed.',
  country_not_playable: 'A non-playable entity is in the answer set.',
  historical_period_missing: 'Historical questions need a period.',
  attribute_unknown: 'The rule uses an unknown attribute.',
  unit_missing: 'The attribute has no unit.',
};
export const issueText = (c: string) => ISSUE_TEXT[c] ?? c.replace(/_/g, ' ');

const ACTION_TEXT: Record<string, string> = {
  verification_note_required: 'Write a note explaining how you checked it.',
  note_required: 'Write a note explaining why.',
  verify_from_needs_verification: 'Send it to verification first.',
  unpublish_first: 'Unpublish it first.',
  unverify_first: 'Move it back to verification before lowering completeness.',
  not_verified: 'Only evidence-verified questions can be approved.',
  invalid_transition: 'That status change is not allowed from here.',
};
/** Turns a server error into a sentence (validation lists keep their codes in brackets for support). */
export function readableError(t: string): string {
  const m = /validation_failed: (.+)$/.exec(t);
  if (m) return `Not ready: ${m[1].split(',').map((c) => `${issueText(c)} (${c})`).join(' ')}`;
  return ACTION_TEXT[t] ?? t;
}

/** How many countries a question would eliminate from each starting pool (World and each continent). */
export function eliminationImpact(ids: string[]) {
  const set = new Set(ids);
  const row = (pool: typeof PLAYABLE) => {
    const n = pool.filter((c) => set.has(c.id)).length;
    return { n, of: pool.length, pct: pool.length ? Math.round((n / pool.length) * 100) : 0 };
  };
  return {
    world: row(PLAYABLE),
    continents: CONTINENT_GROUPS.map((g) => ({ group: g, label: CONTINENT_LABEL[g], ...row(PLAYABLE.filter((c) => c.continent === g)) })),
  };
}

export function ImpactTable({ ids }: { ids: string[] }) {
  const imp = eliminationImpact(ids);
  const tone = (pct: number) => (pct === 0 ? 'text-[var(--muted)]' : pct > 75 ? 'text-[var(--danger)]' : pct < 5 ? 'text-[var(--gold)]' : '');
  return (
    <div className="text-xs" data-testid="impact">
      <p className="mb-1 font-semibold">Estimated elimination impact at the start of a game</p>
      <ul className="grid gap-1 sm:grid-cols-5">
        {[{ label: 'World', ...imp.world }, ...imp.continents].map((r) => (
          <li key={r.label} className="rounded-lg bg-[var(--chip)] px-2 py-1">
            <span className="block text-[var(--muted)]">{r.label}</span>
            <span className={`cz-num text-base ${tone(r.pct)}`}>
              {r.n}/{r.of}
            </span>{' '}
            <span className={tone(r.pct)}>{r.pct}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[var(--muted)]">Later rounds start from fewer countries, so the real share differs. The Question Algorithm section shows exact numbers in a simulated game.</p>
    </div>
  );
}

export function StatusBadge({ s }: { s: QuestionStatus }) {
  return (
    <Badge tone={statusTone(s)}>
      <span title={STATUS_HELP[s]}>{STATUS_LABEL[s] ?? s}</span>
    </Badge>
  );
}

export function CountryChips({ ids, max = 400 }: { ids: string[]; max?: number }) {
  const list = [...ids].sort((a, b) => (BY_ID.get(a)?.name ?? a).localeCompare(BY_ID.get(b)?.name ?? b));
  return (
    <ul className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
      {list.slice(0, max).map((id) => (
        <li key={id} className="inline-flex items-center gap-1 rounded-full bg-fg/10 px-1.5 py-0.5 text-xs">
          <Flag id={id} size={14} />
          {BY_ID.get(id)?.name ?? id}
        </li>
      ))}
    </ul>
  );
}

/** Per-country evidence for one question: list, add, and remove (soft delete, kept in history). */
export function EvidencePanel({ questionId, answerIds, readOnly }: { questionId: string; answerIds: string[]; readOnly?: boolean }) {
  const qc = useQueryClient();
  const ev = useQuery({ queryKey: ['admin', 'evidence', questionId], queryFn: () => adminApi.evidence(questionId) });
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const empty: Partial<Evidence> = { source_name: '', source_url: '', source_type: 'international_organization', excerpt: '', country_ids: [], stance: 'supports', notes: '', accessed_on: new Date().toISOString().slice(0, 10) };
  const [f, setF] = useState<Partial<Evidence>>(empty);
  const covered = new Set((ev.data ?? []).filter((e) => e.stance === 'supports').flatMap((e) => e.country_ids));
  const uncovered = answerIds.filter((id) => !covered.has(id));
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'evidence', questionId] });
    void qc.invalidateQueries({ queryKey: ['admin', 'library'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'qevents', questionId] });
    void qc.invalidateQueries({ queryKey: ['admin', 'validate', questionId] });
  };
  const save = async () => {
    setMsg(null);
    try {
      await adminApi.addEvidence(questionId, f);
      setF(empty);
      setAdding(false);
      setMsg({ ok: true, text: 'Evidence added' });
      refresh();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };
  const remove = async (id: number) => {
    try {
      await adminApi.removeEvidence(id, 'removed in library');
      refresh();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };
  return (
    <div className="space-y-3" data-testid="evidence-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Evidence ({ev.data?.length ?? 0})</h3>
        {!readOnly && !adding && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)} data-testid="evidence-add">
            Add evidence
          </Button>
        )}
      </div>
      <Msg m={msg} />
      {answerIds.length > 0 && (
        <p className={`text-xs ${uncovered.length ? 'text-[var(--gold)]' : 'text-[var(--teal)]'}`} data-testid="evidence-coverage">
          {uncovered.length
            ? `${answerIds.length - uncovered.length} of ${answerIds.length} answer countries are backed by supporting evidence.`
            : `All ${answerIds.length} answer countries are backed by supporting evidence.`}
        </p>
      )}
      {ev.isLoading ? (
        <p className="text-sm text-[var(--muted)]">Loading evidence…</p>
      ) : ev.error ? (
        <ErrorBox error={ev.error} onRetry={() => ev.refetch()} />
      ) : (
        <ul className="space-y-2">
          {(ev.data ?? []).map((e) => (
            <li key={e.id} className="rounded-xl bg-[var(--chip)] p-3 text-sm ring-1 ring-fg/10">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <a href={e.source_url} target="_blank" rel="noreferrer noopener" className="font-semibold underline">
                    {e.source_name}
                  </a>{' '}
                  <Badge tone={e.stance === 'contradicts' ? 'bad' : e.stance === 'supports' ? 'good' : 'neutral'}>{e.stance}</Badge>{' '}
                  <span className="text-xs text-[var(--muted)]">
                    {e.source_type.replace(/_/g, ' ')} · accessed {fmtDate(e.accessed_on)}
                    {e.source_published ? ` · published ${fmtDate(e.source_published)}` : ''}
                    {e.source_updated ? ` · updated ${fmtDate(e.source_updated)}` : ''}
                  </span>
                </div>
                {!readOnly && (
                  <button type="button" className="text-xs underline" onClick={() => void remove(e.id)}>
                    remove
                  </button>
                )}
              </div>
              {e.excerpt && <blockquote className="mt-1 border-s-2 border-fg/20 ps-2 text-xs italic">{e.excerpt}</blockquote>}
              {e.country_ids.length > 0 && (
                <div className="mt-2">
                  <CountryChips ids={e.country_ids} />
                </div>
              )}
              {e.notes && <p className="mt-1 text-xs text-[var(--muted)]">{e.notes}</p>}
            </li>
          ))}
          {!ev.data?.length && <li className="text-sm text-[var(--muted)]">No evidence yet.</li>}
        </ul>
      )}
      {adding && (
        <Card className="space-y-3" data-testid="evidence-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <Labeled label="Source name">
              <input className={inputCls} value={f.source_name ?? ''} onChange={(e) => setF({ ...f, source_name: e.target.value })} aria-label="Evidence source name" />
            </Labeled>
            <Labeled label="Source URL (https)">
              <input className={inputCls} type="url" value={f.source_url ?? ''} onChange={(e) => setF({ ...f, source_url: e.target.value })} aria-label="Evidence source URL" />
            </Labeled>
            <Labeled label="Source type">
              <select className={inputCls} value={f.source_type} onChange={(e) => setF({ ...f, source_type: e.target.value })}>
                {SOURCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </Labeled>
            <Labeled label="Stance">
              <select className={inputCls} value={f.stance} onChange={(e) => setF({ ...f, stance: e.target.value as Evidence['stance'] })}>
                <option value="supports">supports (these countries match)</option>
                <option value="contradicts">contradicts (these countries do not match)</option>
                <option value="context">context only</option>
              </select>
            </Labeled>
            <Labeled label="Source published">
              <input type="date" className={inputCls} value={f.source_published ?? ''} onChange={(e) => setF({ ...f, source_published: e.target.value || null })} />
            </Labeled>
            <Labeled label="Source last updated">
              <input type="date" className={inputCls} value={f.source_updated ?? ''} onChange={(e) => setF({ ...f, source_updated: e.target.value || null })} />
            </Labeled>
            <Labeled label="Date accessed">
              <input type="date" className={inputCls} value={f.accessed_on ?? ''} onChange={(e) => setF({ ...f, accessed_on: e.target.value })} />
            </Labeled>
          </div>
          <Labeled label="Supporting statement (quote or summary from the source)">
            <textarea className={inputCls} rows={2} maxLength={2000} value={f.excerpt ?? ''} onChange={(e) => setF({ ...f, excerpt: e.target.value })} />
          </Labeled>
          <div>
            <p className="mb-1 text-xs font-semibold text-[var(--muted)]">Countries this source covers</p>
            <CountrySelector value={f.country_ids ?? []} onChange={(ids) => setF({ ...f, country_ids: ids })} label="Evidence countries" testId="evidence-countries" allowNonPlayable />
            {answerIds.length > 0 && (
              <button type="button" className="mt-1 text-xs underline" onClick={() => setF({ ...f, country_ids: [...new Set([...(f.country_ids ?? []), ...uncovered])] })}>
                add the {uncovered.length} answer countries without evidence
              </button>
            )}
          </div>
          <Labeled label="Notes">
            <input className={inputCls} value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </Labeled>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void save()} disabled={!f.source_name || !f.source_url} data-testid="evidence-save">
              Save evidence
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/** Library drawer: everything needed to review one question, plus the approval actions. */
export function QuestionDrawerBody({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'question', id], queryFn: () => adminApi.question(id) });
  const val = useQuery({ queryKey: ['admin', 'validate', id], queryFn: () => adminApi.validate(id) });
  const events = useQuery({ queryKey: ['admin', 'qevents', id], queryFn: () => adminApi.questionEvents(id) });
  const versions = useQuery({ queryKey: ['admin', 'qversions', id], queryFn: () => adminApi.questionVersions(id) });
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const answer = d.answer_type === 'explicit_country_set' ? d.explicit_country_ids : (val.data?.matching ?? []);
  const issues = [...new Set([...(val.data?.readiness ?? val.data?.errors ?? [])])];
  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: label });
      setNote('');
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setMsg({ ok: false, text: readableError(errText(e)) });
    } finally {
      setBusy(false);
    }
  };
  const cat = cats.data?.find((c) => c.id === d.category_id);
  const verified = d.status === 'manually_verified' || d.status === 'automatically_verified';
  return (
    <div className="space-y-5 text-sm" data-testid="question-drawer">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <StatusBadge s={d.status} />
          <Badge>{cat?.name ?? d.category_id}</Badge>
          <Badge>difficulty {d.difficulty}</Badge>
          <Badge>{d.answer_type === 'attribute_rule' ? 'dataset rule' : 'explicit set'}</Badge>
          {d.origin !== 'manual' && <Badge tone="accent">{d.origin.replace(/_/g, ' ')}</Badge>}
          {d.current_version > 0 && <Badge>v{d.current_version}</Badge>}
        </div>
        <p className="font-game text-lg font-extrabold leading-snug">{d.statement ? <GlossaryText text={d.statement} glossary={d.glossary} /> : '(no statement)'}</p>
        <p className="mt-1 text-sm" data-testid="drawer-explained">
          {(d.glossary?.length ?? 0) > 0 ? (
            <>
              <b>Explanation:</b> yes, for {d.glossary!.map((g) => `"${g.term}"`).join(', ')}. Tap the underlined word to see what players see.
            </>
          ) : (
            <span className="text-[var(--muted)]">
              <b>Explanation:</b> none.
            </span>
          )}
        </p>
        <p className="mt-1 text-xs text-[var(--muted)]">{STATUS_HELP[d.status]}</p>
      </div>
      <Msg m={msg} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field k="Definition" v={d.definition} />
        <Field k="Reference period" v={d.reference_period} />
        <Field k="Counts" v={d.inclusion_criteria} />
        <Field k="Does not count" v={d.exclusion_criteria} />
        <Field k="Time scope" v={d.temporal_scope.replace(/_/g, ' ')} />
        <Field k="Completeness" v={d.answer_type === 'attribute_rule' ? `computed from dataset (${val.data?.unknown.length ?? 0} without data)` : d.completeness_status} />
        <Field k="Verification method" v={d.verification_method} />
        <Field k="Source" v={d.source_url ? `${d.source_name} — ${d.source_url}` : d.source_name} />
        <Field k="Verified" v={d.verified_at ? fmtDate(d.verified_at) : ''} />
        <Field k="Approved" v={d.approved_at ? fmtDate(d.approved_at) : ''} />
      </div>
      <div>
        <h3 className="mb-1 font-bold">Answer set ({answer.length})</h3>
        <CountryChips ids={answer} />
        {d.uncertain_country_ids.length > 0 && (
          <div className="mt-2">
            <p className="text-xs font-semibold text-[var(--gold)]">Needs investigation ({d.uncertain_country_ids.length})</p>
            <CountryChips ids={d.uncertain_country_ids} />
          </div>
        )}
        <div className="mt-3">
          <ImpactTable ids={answer} />
        </div>
      </div>
      <div>
        <h3 className="mb-1 font-bold">Verification checklist</h3>
        {val.isLoading ? (
          <p className="text-[var(--muted)]">Checking…</p>
        ) : issues.length ? (
          <ul className="list-disc space-y-0.5 ps-5 text-[var(--danger)]" data-testid="readiness">
            {issues.map((i) => (
              <li key={i}>{issueText(i)}</li>
            ))}
          </ul>
        ) : (
          <p className="text-[var(--teal)]" data-testid="readiness-ok">
            All verification requirements are met.
          </p>
        )}
      </div>
      <EvidencePanel questionId={id} answerIds={d.answer_type === 'explicit_country_set' ? d.explicit_country_ids : []} readOnly={d.status === 'archived'} />
      {d.ai_payload && (
        <details className="rounded-xl bg-[var(--chip)] p-3">
          <summary className="cursor-pointer font-semibold">AI suggestion (unverified)</summary>
          <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap text-[11px]">{JSON.stringify(d.ai_payload, null, 2)}</pre>
        </details>
      )}
      <Card className="space-y-3">
        <h3 className="font-bold">Review</h3>
        <Labeled label="Note (required to verify, reject or flag for investigation)">
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} data-testid="drawer-note" />
        </Labeled>
        <div className="flex flex-wrap gap-2">
          {['draft', 'ai_discovered', 'needs_investigation', 'rejected'].includes(d.status) && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run('Sent to verification', () => adminApi.setStatus(id, 'pending_review', note || undefined))} data-testid="drawer-to-verification">
              Send to verification
            </Button>
          )}
          {d.status === 'pending_review' && (
            <Button size="sm" disabled={busy || !note.trim()} onClick={() => void run('Evidence verified', () => adminApi.setStatus(id, 'manually_verified', note))} data-testid="drawer-verify">
              Mark evidence verified
            </Button>
          )}
          {verified && (
            <Button size="sm" variant="gold" disabled={busy} onClick={() => void run('Approved and published', () => adminApi.publish(id))} data-testid="drawer-approve">
              Approve and publish
            </Button>
          )}
          {d.status === 'published' && (
            <Button size="sm" variant="danger" disabled={busy} onClick={() => void run('Unpublished', () => adminApi.unpublish(id))}>
              Unpublish
            </Button>
          )}
          {!['published', 'archived'].includes(d.status) && (
            <>
              <Button size="sm" variant="secondary" disabled={busy || !note.trim()} onClick={() => void run('Flagged for investigation', () => adminApi.setStatus(id, 'needs_investigation', note))}>
                Needs investigation
              </Button>
              <Button size="sm" variant="danger" disabled={busy || !note.trim()} onClick={() => void run('Rejected', () => adminApi.setStatus(id, 'rejected', note))} data-testid="drawer-reject">
                Reject
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run('Archived', () => adminApi.setStatus(id, 'archived', note || undefined))}>
                Archive
              </Button>
            </>
          )}
          <Link to={`/admin/questions/${id}`} onClick={onClose} className="self-center text-sm font-semibold underline" data-testid="drawer-edit">
            Open editor
          </Link>
        </div>
        <p className="text-xs text-[var(--muted)]">Publishing is the approval step: nothing reaches players without it. Published versions are immutable; edits create a new version on the next publish.</p>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="mb-1 font-bold">Published versions</h3>
          <ul className="space-y-1 text-xs">
            {(versions.data ?? []).map((v) => (
              <li key={v.id}>
                v{v.version} · {fmtDate(v.published_at)} · {v.matching_country_ids.length} countries
              </li>
            ))}
            {!versions.data?.length && <li className="text-[var(--muted)]">Never published.</li>}
          </ul>
        </div>
        <div>
          <h3 className="mb-1 font-bold">History</h3>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-xs" data-testid="drawer-history">
            {(events.data ?? []).map((e) => (
              <li key={e.id}>
                <span className="text-[var(--muted)]">{new Date(e.created_at).toLocaleString()}</span> · <strong>{e.action.replace('status:', '→ ')}</strong>
                {typeof e.details?.note === 'string' && e.details.note ? ` — ${e.details.note}` : ''}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function Field({ k, v }: { k: string; v: string | null | undefined }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{k}</p>
      <p className={v ? 'break-words' : 'text-[var(--muted)]'}>{v || '—'}</p>
    </div>
  );
}
