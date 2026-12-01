import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import { COUNTRIES, BY_ID, normalizeSearch } from '@/features/countries/registry';
import { adminApi, FRESHNESS_LABEL, QUESTION_STATUSES, STAGE_LABEL, STATUS_LABEL, type FreshnessStatus, type LibraryRow, type Stage } from './adminApi';
import { AuditPanel, BulkBar, FreshnessBadge } from './LibraryTools';
import { fmtDate, H1, inputCls, Table } from './common';
import { QuestionDrawerBody, StatusBadge } from './QuestionDetails';

type SortKey = 'updated' | 'created' | 'verified' | 'published';
const SORTS: [SortKey, string][] = [
  ['updated', 'Last edited'],
  ['created', 'Created'],
  ['verified', 'Verified'],
  ['published', 'Published'],
];
const VERIFICATION: [string, string][] = [
  ['', 'Any verification state'],
  ['complete', 'Completeness confirmed'],
  ['partial', 'Completeness partial'],
  ['unchecked', 'Completeness not checked'],
  ['evidence', 'Has evidence'],
  ['no_evidence', 'No evidence'],
  ['uncertain', 'Has uncertain countries'],
  ['dataset', 'Dataset rule'],
];

const dateOf = (r: LibraryRow, k: SortKey) => (k === 'created' ? r.created_at : k === 'verified' ? r.verified_at : k === 'published' ? r.published_at : r.updated_at) ?? '';

/** Same as the DB's search_norm: ignore case, numbers, dash/quote styles and extra spaces, so text copied
 * from a challenge round ("Round 5. … all 5 …", which uses that round's count) still finds the stored statement. */
const searchNorm = (s: string) =>
  s
    .replace(/^\s*round\s*\d+\s*[.:)]?\s*/i, '')
    .toLowerCase()
    // A round rewrites "Eliminate all 6 countries" to "Eliminate the 1 country" / "the 2 …" (statementForRound).
    .replace(/^eliminate (all|the) \d+ (countries |country )?/, 'eliminate ').replace(/[0-9]+|[-‐‑‒–—―'‘’"“”`]/g, ' ').replace(/\s+/g, ' ').trim();

/** Question Library: search, filter, sort, and review questions in a details drawer. */
export function QuestionsPage() {
  const q = useQuery({ queryKey: ['admin', 'library'], queryFn: adminApi.library });
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const groups = useQuery({ queryKey: ['admin', 'groups'], queryFn: adminApi.groups });
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) ?? '';
  const setP = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: true });
  };
  const [text, setText] = useState(get('q'));
  const [countryText, setCountryText] = useState('');
  const country = get('country');
  const status = get('status');
  const cat = get('category');
  const group = get('group');
  const diff = get('difficulty');
  const verif = get('verification');
  const source = get('source');
  const sort = (get('sort') || 'updated') as SortKey;
  const open = get('open');
  const fresh = get('freshness');
  const stage = get('stage');
  const explained = get('explained');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const countryMatches = useMemo(() => {
    const nq = normalizeSearch(countryText);
    return nq ? COUNTRIES.filter((c) => c.search.includes(nq)).slice(0, 8) : [];
  }, [countryText]);
  const sources = useMemo(() => [...new Set((q.data ?? []).map((r) => r.source_name).filter(Boolean))].sort(), [q.data]);

  const rows = useMemo(() => {
    const t = searchNorm(text);
    return (q.data ?? [])
      .filter(
        (r) =>
          (!t || searchNorm(r.statement).includes(t)) &&
          (!country || r.country_ids.includes(country)) &&
          (!status || r.status === status) &&
          (!cat || r.category_id === cat) &&
          (!group || r.group_id === group) &&
          (!diff || String(r.difficulty) === diff) &&
          (!source || r.source_name === source) &&
          (!fresh || (r.freshness_status ?? 'current') === fresh) &&
          (!stage || r.stage === stage) &&
          (!explained || (explained === 'yes') === (r.glossary?.length ?? 0) > 0) &&
          (!verif ||
            (verif === 'evidence' && r.evidence_count > 0) ||
            (verif === 'no_evidence' && r.evidence_count === 0) ||
            (verif === 'uncertain' && r.uncertain_count > 0) ||
            (verif === 'dataset' && r.answer_type === 'attribute_rule') ||
            (r.answer_type === 'explicit_country_set' && r.completeness_status === verif)),
      )
      .sort((a, b) => dateOf(b, sort).localeCompare(dateOf(a, sort)));
  }, [q.data, text, country, status, cat, group, diff, source, verif, fresh, stage, explained, sort]);

  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const catName = (id: string | null) => cats.data?.find((c) => c.id === id)?.name ?? id ?? '—';
  const counts = (q.data ?? []).reduce<Record<string, number>>((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {});
  const anyFilter = !!(text || country || status || cat || group || diff || verif || source || fresh || stage || explained);
  const visiblePicked = rows.filter((r) => picked.has(r.id)).map((r) => r.id);

  return (
    <div className="space-y-4" data-testid="library">
      <H1
        actions={
          <Link to="/admin/questions/new">
            <Button size="sm" data-testid="new-question">
              Add question
            </Button>
          </Link>
        }
      >
        Questions
      </H1>
      <p className="-mt-3 text-sm text-[var(--muted)]">
        Every question in the library, whatever its stage. Only published questions that are not outdated can appear in new challenges. Tick questions to approve, refresh,
        reject or archive several at once.
      </p>
      <AuditPanel onOpen={(id) => setP('open', id)} />
      <div className="flex flex-wrap gap-1.5 text-xs" aria-label="Questions by status">
        {QUESTION_STATUSES.filter((s) => counts[s]).map((s) => (
          <button key={s} type="button" onClick={() => setP('status', status === s ? '' : s)} className={`rounded-full px-2.5 py-1 ring-1 ring-fg/15 ${status === s ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'bg-[var(--chip)]'}`}>
            {STATUS_LABEL[s]} <span className="tabular-nums opacity-70">{counts[s]}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input
          className={inputCls}
          placeholder="Search statement"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setP('q', e.target.value);
          }}
          aria-label="Search statement"
          data-testid="library-search"
        />
        <div className="relative">
          {country ? (
            <button type="button" className={`${inputCls} flex items-center justify-between text-start`} onClick={() => setP('country', '')} data-testid="library-country-chip">
              <span>Country: {BY_ID.get(country)?.name ?? country}</span> <span aria-hidden>×</span>
            </button>
          ) : (
            <>
              <input className={inputCls} placeholder="Search by country" value={countryText} onChange={(e) => setCountryText(e.target.value)} aria-label="Search by country" data-testid="library-country" />
              {countryMatches.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full rounded-lg bg-[var(--panel-solid)] p-1 text-sm shadow-lg ring-1 ring-fg/15">
                  {countryMatches.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="w-full rounded px-2 py-1 text-start hover:bg-fg/10"
                        onClick={() => {
                          setP('country', c.id);
                          setCountryText('');
                        }}
                      >
                        {c.name} <span className="text-xs text-[var(--muted)]">{c.id}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        <select className={inputCls} value={status} onChange={(e) => setP('status', e.target.value)} aria-label="Status" data-testid="library-status">
          <option value="">All statuses</option>
          {QUESTION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select className={inputCls} value={verif} onChange={(e) => setP('verification', e.target.value)} aria-label="Verification">
          {VERIFICATION.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select className={inputCls} value={group} onChange={(e) => setP('group', e.target.value)} aria-label="Category group">
          <option value="">All groups</option>
          {(groups.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <select className={inputCls} value={cat} onChange={(e) => setP('category', e.target.value)} aria-label="Category" data-testid="library-category">
          <option value="">All categories</option>
          {(cats.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className={inputCls} value={diff} onChange={(e) => setP('difficulty', e.target.value)} aria-label="Difficulty">
          <option value="">Any difficulty</option>
          {[1, 2, 3, 4].map((d) => (
            <option key={d} value={d}>
              Difficulty {d}
            </option>
          ))}
        </select>
        <select className={inputCls} value={stage} onChange={(e) => setP('stage', e.target.value)} aria-label="Stage" data-testid="library-stage">
          <option value="">Any stage</option>
          {(Object.keys(STAGE_LABEL) as Stage[]).map((st) => (
            <option key={st} value={st}>
              {STAGE_LABEL[st]}
            </option>
          ))}
        </select>
        <select className={inputCls} value={fresh} onChange={(e) => setP('freshness', e.target.value)} aria-label="Freshness" data-testid="library-freshness">
          <option value="">Any freshness</option>
          {(Object.keys(FRESHNESS_LABEL) as FreshnessStatus[]).map((f) => (
            <option key={f} value={f}>
              {FRESHNESS_LABEL[f]}
            </option>
          ))}
        </select>
        <select className={inputCls} value={explained} onChange={(e) => setP('explained', e.target.value)} aria-label="Explanations" data-testid="library-explained">
          <option value="">Any explanation</option>
          <option value="yes">Has an explained word</option>
          <option value="no">No explained word</option>
        </select>
        <select className={inputCls} value={source} onChange={(e) => setP('source', e.target.value)} aria-label="Source">
          <option value="">Any source</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
        <span data-testid="library-count">
          {rows.length} of {q.data?.length ?? 0} questions
          <button type="button" className="ms-2 underline" onClick={() => setPicked(visiblePicked.length === rows.length ? new Set() : new Set(rows.map((r) => r.id)))} data-testid="library-pick-all">
            {visiblePicked.length === rows.length && rows.length > 0 ? 'select none' : 'select all shown'}
          </button>
          {anyFilter && (
            <button
              type="button"
              className="ms-2 underline"
              onClick={() => {
                setText('');
                setSp(new URLSearchParams(sort !== 'updated' ? { sort } : {}), { replace: true });
              }}
            >
              clear filters
            </button>
          )}
        </span>
        <label className="flex items-center gap-2">
          Sort by
          <select className={`${inputCls} w-auto py-1`} value={sort} onChange={(e) => setP('sort', e.target.value === 'updated' ? '' : e.target.value)} aria-label="Sort">
            {SORTS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <BulkBar ids={visiblePicked} onDone={() => setPicked(new Set())} />
      {rows.length === 0 ? (
        <p className="rounded-xl bg-[var(--chip)] p-6 text-center text-sm text-[var(--muted)]">{anyFilter ? 'No question matches these filters.' : 'No questions yet. Create one or use Question Discovery.'}</p>
      ) : (
        <Table head={['', 'Statement', 'Category', 'Diff.', 'Countries', 'Evidence', 'Status', SORTS.find(([k]) => k === sort)![1]]}>
          {rows.map((r) => (
            <tr key={r.id} className="cursor-pointer hover:bg-fg/5" onClick={() => setP('open', r.id)} data-testid="library-row">
              <td onClick={(e) => e.stopPropagation()} className="w-8">
                <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select: ${r.statement}`} data-testid="library-pick" />
              </td>
              <td className="max-w-[420px]">
                <button type="button" className="text-start hover:underline" onClick={() => setP('open', r.id)}>
                  {r.statement || <em className="text-[var(--muted)]">(empty)</em>}
                </button>
                {(r.glossary?.length ?? 0) > 0 && (
                  <div className="text-xs text-[var(--muted)]" data-testid="library-explained-terms">
                    Explained: {r.glossary!.map((g) => g.term).join(', ')}
                  </div>
                )}
                {r.is_fixture && <Badge className="ms-2">fixture</Badge>}
                {r.origin === 'ai_discovery' && (
                  <Badge tone="accent" className="ms-2">
                    AI
                  </Badge>
                )}
              </td>
              <td className="text-xs">{catName(r.category_id)}</td>
              <td className="tabular-nums">{r.difficulty}</td>
              <td className="tabular-nums text-xs">
                {r.country_ids.length}
                {r.answer_type === 'attribute_rule' ? ' (rule)' : ''}
              </td>
              <td className="text-xs">
                {r.answer_type === 'attribute_rule' ? 'dataset' : r.evidence_count ? `${r.evidence_count} item(s)` : <span className="text-[var(--gold)]">none</span>}
                {r.uncertain_count > 0 && <span className="ms-1 text-[var(--gold)]">· {r.uncertain_count} uncertain</span>}
              </td>
              <td>
                <StatusBadge s={r.status} />
                {r.stage && STAGE_LABEL[r.stage] !== STATUS_LABEL[r.status] && <span className="mt-0.5 block text-[11px] text-[var(--muted)]">{STAGE_LABEL[r.stage]}</span>}
                <FreshnessBadge s={r.freshness_status} note={r.freshness_note} />
              </td>
              <td className="whitespace-nowrap text-xs">{fmtDate(dateOf(r, sort) || null)}</td>
            </tr>
          ))}
        </Table>
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setP('open', '')} title="Question details" wide="xl" testId="question-dialog">
        {open && <QuestionDrawerBody id={open} onClose={() => setP('open', '')} />}
      </Dialog>
    </div>
  );
}
