import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { PLAYABLE, countryName } from '@/features/countries/registry';
import { validateQuestion } from '@/lib/engine/validation';
import { adminApi, STATUS_HELP, type QuestionRow } from './adminApi';
import { errText, H1, inputCls, Labeled, Msg } from './common';
import { CountrySelector } from './CountrySelector';
import { EvidencePanel, ImpactTable, issueText, readableError, StatusBadge } from './QuestionDetails';

const LANGS = ['es', 'fr', 'de', 'pt', 'ar'] as const;
const OPS: Record<string, string[]> = {
  number: ['gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq'],
  boolean: ['is_true', 'is_false'],
  list: ['contains', 'not_contains'],
  text: ['contains', 'not_contains'],
};

const EMPTY: Partial<QuestionRow> = {
  statement: '',
  statement_i18n: {},
  category_id: 'geography',
  difficulty: 2,
  answer_type: 'attribute_rule',
  rule: { attribute: 'population', operator: 'gt', value: 0 },
  explicit_country_ids: [],
  definition: '',
  explanation: '',
  explanation_i18n: {},
  source_name: '',
  source_organization: '',
  source_url: '',
  source_dataset: '',
  reference_period: '',
  retrieval_date: null,
  verification_notes: '',
  family: '',
  leakage_risk: 'low',
  source_quality: 2,
  is_historical: false,
  is_disputed: false,
  answer_complete: false,
};

const EDITABLE = Object.keys(EMPTY) as (keyof QuestionRow)[];

/** Verification metadata, saved through admin_save_question_meta (separate from the working copy). */
const META_EMPTY: Partial<QuestionRow> = {
  inclusion_criteria: '',
  exclusion_criteria: '',
  temporal_scope: 'current',
  completeness_status: 'unchecked',
  uncertain_country_ids: [],
  verification_method: '',
  interest: null,
};
const META_KEYS = Object.keys(META_EMPTY) as (keyof QuestionRow)[];
const sameMeta = (a: Partial<QuestionRow>, b: Partial<QuestionRow>) => META_KEYS.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));

export function QuestionEditor() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'question', id], enabled: !isNew, queryFn: () => adminApi.question(id!) });
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const attrs = useQuery({ queryKey: ['admin', 'attributes'], queryFn: adminApi.attributes });
  const events = useQuery({ queryKey: ['admin', 'qevents', id], enabled: !isNew, queryFn: () => adminApi.questionEvents(id!) });
  const versions = useQuery({ queryKey: ['admin', 'qversions', id], enabled: !isNew, queryFn: () => adminApi.questionVersions(id!) });
  const [f, setF] = useState<Partial<QuestionRow>>(EMPTY);
  const [meta, setMeta] = useState<Partial<QuestionRow>>(META_EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState<{ matching: string[]; unknown: string[]; errors?: string[]; readiness?: string[] } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.data) {
      setF(Object.fromEntries(EDITABLE.map((k) => [k, q.data[k]])) as Partial<QuestionRow>);
      setMeta(Object.fromEntries(META_KEYS.map((k) => [k, q.data[k] ?? META_EMPTY[k]])) as Partial<QuestionRow>);
    }
  }, [q.data]);
  const setM = <K extends keyof QuestionRow>(k: K, v: QuestionRow[K] | null) => setMeta((p) => ({ ...p, [k]: v }));

  const set = <K extends keyof QuestionRow>(k: K, v: QuestionRow[K] | null) => setF((p) => ({ ...p, [k]: v }));
  const attr = attrs.data?.find((a) => a.id === f.rule?.attribute);
  const ops = OPS[attr?.value_type ?? 'number'];
  const status = q.data?.status ?? 'draft';
  const readOnly = status === 'archived';

  // Local, instant checks with the same engine rules (the server re-validates everything on publish).
  const localIssues = useMemo(() => {
    if (!preview || !attrs.data || !cats.data) return [];
    const ids = new Set(PLAYABLE.map((c) => c.id));
    return validateQuestion(
      {
        statement: f.statement ?? '',
        categoryId: f.category_id ?? '',
        difficulty: f.difficulty ?? 0,
        answerType: f.answer_type ?? 'attribute_rule',
        rule: (f.rule as never) ?? null,
        explicitCountryIds: f.explicit_country_ids ?? [],
        definition: f.definition ?? '',
        sourceName: f.source_name ?? '',
        sourceUrl: f.source_url ?? '',
        referencePeriod: f.reference_period ?? '',
        isHistorical: !!f.is_historical,
        isDisputed: !!f.is_disputed,
        answerComplete: !!f.answer_complete,
        leakageRisk: f.leakage_risk ?? 'low',
      },
      {
        playableIds: ids,
        allIds: ids,
        categoryIds: new Set(cats.data.map((c) => c.id)),
        attributes: new Map(attrs.data.map((a) => [a.id, { id: a.id, valueType: a.value_type as never, unit: a.unit, referencePeriod: a.reference_period }])),
        resolved: preview,
      },
    );
  }, [preview, f, attrs.data, cats.data]);
  const localErrors = localIssues.map((i) => `${i.severity === 'warning' ? 'warning: ' : ''}${i.code}${i.detail ? ` (${i.detail})` : ''}`);

  const run = async (label: string, fn: () => Promise<unknown>, after?: (r: unknown) => void) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      setMsg({ ok: true, text: label });
      after?.(r);
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setMsg({ ok: false, text: readableError(errText(e)) });
    } finally {
      setBusy(false);
    }
  };

  const doPreview = () =>
    run('Preview updated', async () => {
      if (f.answer_type === 'attribute_rule') setPreview(await adminApi.previewRule(f.rule));
      else setPreview({ matching: f.explicit_country_ids ?? [], unknown: [] });
    });
  // Saving never publishes: the question keeps (or returns to) a draft status until verified and approved.
  const save = (submit = false) =>
    run(submit ? 'Saved and sent to verification' : 'Saved', async () => {
      const qid = await adminApi.saveQuestion(id ?? null, { ...f, answer_complete: f.answer_type === 'explicit_country_set' ? meta.completeness_status === 'complete' : f.answer_complete });
      const metaChanged = isNew || !q.data || !sameMeta(meta, q.data);
      if (metaChanged) await adminApi.saveMeta(qid, meta);
      if (submit) await adminApi.setStatus(qid, 'pending_review');
      return qid;
    }, (newId) => {
      if (isNew && typeof newId === 'string') nav(`/admin/questions/${newId}`, { replace: true });
    });
  const validate = () => run('Validation complete', async () => setPreview(await adminApi.validate(id!)));

  if (!isNew && q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;

  return (
    <div className="space-y-5" data-testid="question-editor">
      <H1
        actions={
          <>
            <Link to="/admin/questions">
              <Button size="sm" variant="ghost">Back</Button>
            </Link>
            {!isNew && q.data && <StatusBadge s={q.data.status} />}
            {!isNew && <Badge>v{q.data?.current_version ?? 0}</Badge>}
          </>
        }
      >
        {isNew ? 'New question' : 'Edit question'}
      </H1>
      <Msg m={msg} />
      {!isNew && q.data && <p className="text-xs text-[var(--muted)]">{STATUS_HELP[q.data.status]}</p>}
      <Card className="space-y-4">
        <Labeled label={`Statement (English, ${(f.statement ?? '').length}/220)`} hint="Phrase as an elimination statement: “Eliminate countries…”. Avoid name/letter-based questions.">
          <textarea className={inputCls} rows={2} maxLength={220} value={f.statement ?? ''} onChange={(e) => set('statement', e.target.value)} disabled={readOnly} data-testid="q-statement" />
        </Labeled>
        <details>
          <summary className="cursor-pointer text-sm text-[var(--muted)]">Translations</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {LANGS.map((l) => (
              <Labeled key={l} label={`Statement (${l})`}>
                <input dir={l === 'ar' ? 'rtl' : 'ltr'} className={inputCls} value={f.statement_i18n?.[l] ?? ''} onChange={(e) => set('statement_i18n', { ...(f.statement_i18n ?? {}), [l]: e.target.value })} disabled={readOnly} />
              </Labeled>
            ))}
          </div>
        </details>
        <div className="grid gap-3 sm:grid-cols-4">
          <Labeled label="Category">
            <select className={inputCls} value={f.category_id ?? ''} onChange={(e) => set('category_id', e.target.value)} disabled={readOnly}>
              {(cats.data ?? []).filter((c) => c.enabled || c.id === f.category_id).map((c) => (
                <option key={c.id} value={c.id} title={c.description}>{c.name}</option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Difficulty (1–4)">
            <input type="number" min={1} max={4} className={inputCls} value={f.difficulty ?? 1} onChange={(e) => set('difficulty', Number(e.target.value))} disabled={readOnly} />
          </Labeled>
          <Labeled label="Leakage risk">
            <select className={inputCls} value={f.leakage_risk} onChange={(e) => set('leakage_risk', e.target.value as QuestionRow['leakage_risk'])} disabled={readOnly}>
              <option>low</option>
              <option>medium</option>
              <option>high</option>
            </select>
          </Labeled>
          <Labeled label="Family (uniqueness group)">
            <input className={inputCls} value={f.family ?? ''} onChange={(e) => set('family', e.target.value)} disabled={readOnly} />
          </Labeled>
        </div>
        <fieldset className="rounded-xl border border-fg/10 p-4">
          <legend className="px-1 text-sm font-semibold">Answer</legend>
          <div className="mb-3 flex gap-4 text-sm">
            {(['attribute_rule', 'explicit_country_set'] as const).map((t) => (
              <label key={t} className="flex items-center gap-2">
                <input type="radio" name="atype" checked={f.answer_type === t} onChange={() => set('answer_type', t)} disabled={readOnly} />
                {t === 'attribute_rule' ? 'Attribute rule' : 'Explicit country set'}
              </label>
            ))}
          </div>
          {f.answer_type === 'attribute_rule' ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <Labeled label="Attribute">
                <select className={inputCls} value={f.rule?.attribute ?? ''} onChange={(e) => set('rule', { ...(f.rule ?? { operator: 'gt' }), attribute: e.target.value, operator: OPS[attrs.data?.find((a) => a.id === e.target.value)?.value_type ?? 'number'][0] })} disabled={readOnly}>
                  {(attrs.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>{a.label} ({a.value_type}{a.unit ? `, ${a.unit}` : ''})</option>
                  ))}
                </select>
              </Labeled>
              <Labeled label="Operator">
                <select className={inputCls} value={f.rule?.operator ?? ''} onChange={(e) => set('rule', { ...f.rule!, operator: e.target.value })} disabled={readOnly}>
                  {ops.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </Labeled>
              {!['is_true', 'is_false'].includes(f.rule?.operator ?? '') && (
                <Labeled label="Value">
                  <input
                    className={inputCls}
                    value={f.rule?.value ?? ''}
                    onChange={(e) => set('rule', { ...f.rule!, value: attr?.value_type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value })}
                    disabled={readOnly}
                  />
                </Labeled>
              )}
              {f.rule?.operator === 'between' && (
                <Labeled label="Value 2">
                  <input className={inputCls} value={f.rule?.value2 ?? ''} onChange={(e) => set('rule', { ...f.rule!, value2: Number(e.target.value) })} disabled={readOnly} />
                </Labeled>
              )}
            </div>
          ) : (
            <CountrySelector value={f.explicit_country_ids ?? []} onChange={(ids) => set('explicit_country_ids', ids)} disabled={readOnly} label="Matching countries" testId="answer-countries" />
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={doPreview} disabled={busy}>Preview answer set</Button>
            {!isNew && <Button size="sm" variant="secondary" onClick={validate} disabled={busy}>Validate saved version</Button>}
          </div>
          {preview && (
            <div className="mt-3 space-y-2 text-sm" data-testid="q-preview">
              <p>
                <strong>{preview.matching.length}</strong> matching · <strong>{preview.unknown.length}</strong> without data · {195 - preview.matching.length - preview.unknown.length} not matching
              </p>
              {[...(preview.errors ?? []), ...localErrors].length > 0 && (
                <ul className="list-disc ps-5 text-[var(--danger)]">
                  {[...new Set([...(preview.errors ?? []), ...localErrors])].map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
              <p className="max-h-32 overflow-y-auto text-xs text-[var(--muted)]">{preview.matching.map((c) => countryName(c, 'en')).join(', ')}</p>
              {preview.unknown.length > 0 && <p className="text-xs text-[var(--gold)]">Unknown: {preview.unknown.map((c) => countryName(c, 'en')).join(', ')}</p>}
              {(preview.readiness ?? []).length > 0 && (
                <div>
                  <p className="text-xs font-semibold">Still needed before it can be marked evidence verified:</p>
                  <ul className="list-disc ps-5 text-xs text-[var(--gold)]">
                    {[...new Set(preview.readiness)].filter((e) => !(preview.errors ?? []).includes(e)).map((e) => (
                      <li key={e}>{issueText(e)}</li>
                    ))}
                  </ul>
                </div>
              )}
              <ImpactTable ids={preview.matching} />
            </div>
          )}
        </fieldset>
        <Labeled label="Definition (how the rule is interpreted)">
          <textarea className={inputCls} rows={2} value={f.definition ?? ''} onChange={(e) => set('definition', e.target.value)} disabled={readOnly} />
        </Labeled>
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="What counts (inclusion criteria)" hint="e.g. “Apple-owned retail stores open on 1 Jan 2026”.">
            <textarea className={inputCls} rows={2} maxLength={1000} value={meta.inclusion_criteria ?? ''} onChange={(e) => setM('inclusion_criteria', e.target.value)} disabled={readOnly} data-testid="q-inclusion" />
          </Labeled>
          <Labeled label="What does not count (exclusion criteria)" hint="e.g. “authorised resellers, online stores, third-party shops”.">
            <textarea className={inputCls} rows={2} maxLength={1000} value={meta.exclusion_criteria ?? ''} onChange={(e) => setM('exclusion_criteria', e.target.value)} disabled={readOnly} />
          </Labeled>
          <Labeled label="Time scope">
            <select className={inputCls} value={meta.temporal_scope} onChange={(e) => setM('temporal_scope', e.target.value as QuestionRow['temporal_scope'])} disabled={readOnly}>
              <option value="current">Current status (state the date in the reference period)</option>
              <option value="as_of_date">As of a specific date</option>
              <option value="period">During a period</option>
              <option value="ever">Ever (historical, any time)</option>
            </select>
          </Labeled>
          <Labeled label="Interest for players (1–5, optional)" hint="A secondary ranking signal only; never evidence.">
            <select className={inputCls} value={meta.interest ?? ''} onChange={(e) => setM('interest', e.target.value ? Number(e.target.value) : null)} disabled={readOnly}>
              <option value="">Not rated</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Labeled>
        </div>
        <Labeled label="Explanation (shown after the round)">
          <textarea className={inputCls} rows={2} value={f.explanation ?? ''} onChange={(e) => set('explanation', e.target.value)} disabled={readOnly} />
        </Labeled>
        <div className="grid gap-3 sm:grid-cols-3">
          <Labeled label="Source name"><input className={inputCls} value={f.source_name ?? ''} onChange={(e) => set('source_name', e.target.value)} disabled={readOnly} /></Labeled>
          <Labeled label="Source organization"><input className={inputCls} value={f.source_organization ?? ''} onChange={(e) => set('source_organization', e.target.value)} disabled={readOnly} /></Labeled>
          <Labeled label="Source URL"><input className={inputCls} type="url" value={f.source_url ?? ''} onChange={(e) => set('source_url', e.target.value)} disabled={readOnly} /></Labeled>
          <Labeled label="Dataset"><input className={inputCls} value={f.source_dataset ?? ''} onChange={(e) => set('source_dataset', e.target.value)} disabled={readOnly} /></Labeled>
          <Labeled label="Reference period"><input className={inputCls} value={f.reference_period ?? ''} onChange={(e) => set('reference_period', e.target.value)} disabled={readOnly} /></Labeled>
          <Labeled label="Retrieval date"><input className={inputCls} type="date" value={f.retrieval_date ?? ''} onChange={(e) => set('retrieval_date', e.target.value || null)} disabled={readOnly} /></Labeled>
          <Labeled label="Source quality (1–3)"><input className={inputCls} type="number" min={1} max={3} value={f.source_quality ?? 2} onChange={(e) => set('source_quality', Number(e.target.value))} disabled={readOnly} /></Labeled>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          {(['is_historical', 'is_disputed'] as const).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="checkbox" checked={!!f[k]} onChange={(e) => set(k, e.target.checked)} disabled={readOnly} />
              {k.replace(/_/g, ' ')}
            </label>
          ))}
        </div>
        {f.answer_type === 'explicit_country_set' && (
          <fieldset className="space-y-3 rounded-xl border border-fg/10 p-4" data-testid="q-completeness">
            <legend className="px-1 text-sm font-semibold">Completeness</legend>
            <p className="text-xs text-[var(--muted)]">A list of matching countries is not enough: every playable country must be checked as a match or a non-match. Countries you could not check go under “needs investigation”, never silently into “no”.</p>
            <Labeled label="Completeness status">
              <select className={`${inputCls} max-w-md`} value={meta.completeness_status} onChange={(e) => setM('completeness_status', e.target.value as QuestionRow['completeness_status'])} disabled={readOnly} data-testid="q-completeness-status">
                <option value="unchecked">Not checked yet</option>
                <option value="partial">Partly checked</option>
                <option value="complete">Complete: every playable country checked</option>
              </select>
            </Labeled>
            <details open={(meta.uncertain_country_ids ?? []).length > 0}>
              <summary className="cursor-pointer text-sm">Countries that need investigation ({(meta.uncertain_country_ids ?? []).length})</summary>
              <div className="mt-2">
                <CountrySelector value={meta.uncertain_country_ids ?? []} onChange={(ids) => setM('uncertain_country_ids', ids)} disabled={readOnly} label="Uncertain countries" testId="uncertain-countries" />
              </div>
            </details>
            <Labeled label="Verification method" hint="How the full set was checked, e.g. “Compared the official member list on opec.org (1 Nov 2026) with all 195 countries”.">
              <input className={inputCls} maxLength={400} value={meta.verification_method ?? ''} onChange={(e) => setM('verification_method', e.target.value)} disabled={readOnly} data-testid="q-method" />
            </Labeled>
          </fieldset>
        )}
        <Labeled label="Verification notes">
          <textarea className={inputCls} rows={2} value={f.verification_notes ?? ''} onChange={(e) => set('verification_notes', e.target.value)} disabled={readOnly} />
        </Labeled>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save(false)} disabled={busy || readOnly} data-testid="q-save">Save draft</Button>
          {!['published', 'pending_review'].includes(status) && (
            <Button variant="secondary" onClick={() => save(true)} disabled={busy || readOnly} data-testid="q-submit">
              Save and submit for verification
            </Button>
          )}
          {(status === 'published' || status.endsWith('verified')) && <p className="self-center text-xs text-[var(--gold)]">Saving changes returns the question to draft. Existing challenges keep their published version.</p>}
        </div>
      </Card>

      {!isNew && q.data && (
        <Card className="space-y-3">
          <h2 className="font-bold">Workflow</h2>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => run('Sent to verification', () => adminApi.setStatus(id!, 'pending_review'))}>Send to verification</Button>
            <Button size="sm" variant="secondary" disabled={busy || !note.trim()} onClick={() => run('Flagged for investigation', () => adminApi.setStatus(id!, 'needs_investigation', note))}>Needs investigation</Button>
            <Button size="sm" variant="secondary" disabled={busy || !note.trim()} onClick={() => run('Rejected', () => adminApi.setStatus(id!, 'rejected', note))}>Reject</Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => run('Back to draft', () => adminApi.setStatus(id!, 'draft'))}>Back to draft</Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => run('Archived', () => adminApi.setStatus(id!, 'archived'))}>Archive</Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => run('Duplicated', () => adminApi.duplicate(id!), (nid) => nav(`/admin/questions/${nid as string}`))}>Duplicate</Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Labeled label="Review note (required to verify, reject or flag)">
              <input className={`${inputCls} min-w-[280px]`} value={note} onChange={(e) => setNote(e.target.value)} />
            </Labeled>
            <Button size="sm" disabled={busy || !note.trim()} onClick={() => run('Manually verified', () => adminApi.setStatus(id!, 'manually_verified', note))}>Mark evidence verified</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="gold" disabled={busy || !status.endsWith('verified')} onClick={() => run('Approved and published', () => adminApi.publish(id!))} data-testid="q-publish">Approve and publish</Button>
            <Button size="sm" variant="danger" disabled={busy || status !== 'published'} onClick={() => run('Unpublished', () => adminApi.unpublish(id!))}>Unpublish</Button>
          </div>
        </Card>
      )}

      {!isNew && q.data && (
        <Card>
          <EvidencePanel questionId={id!} answerIds={f.answer_type === 'explicit_country_set' ? (f.explicit_country_ids ?? []) : []} readOnly={readOnly} />
        </Card>
      )}

      {!isNew && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h2 className="mb-2 font-bold">Published versions</h2>
            <ul className="space-y-1 text-sm">
              {(versions.data ?? []).map((v) => (
                <li key={v.id} className="flex justify-between gap-3">
                  <span>v{v.version} · {v.statement}</span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">{v.matching_country_ids.length} match</span>
                </li>
              ))}
              {!versions.data?.length && <li className="text-[var(--muted)]">None yet</li>}
            </ul>
          </Card>
          <Card>
            <h2 className="mb-2 font-bold">History</h2>
            <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
              {(events.data ?? []).map((e) => (
                <li key={e.id}>
                  <span className="text-[var(--muted)]">{new Date(e.created_at).toLocaleString()}</span> · <strong>{e.action}</strong> {Object.keys(e.details).length ? JSON.stringify(e.details) : ''}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
