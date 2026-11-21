import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { COUNTRIES, normalizeSearch } from '@/features/countries/registry';
import { adminApi, type Topic } from './adminApi';
import { CountrySelector } from './CountrySelector';
import { errText, FeatureTag, H1, inputCls, Labeled, Msg } from './common';
import { StatusBadge } from './QuestionDetails';
import { DiscoveryJobs } from './DiscoveryJobs';

/** One AI suggestion as returned by the discover-questions function (always unverified). */
export interface AiCandidate {
  statement: string;
  alternative_wordings: string[];
  category_group: string;
  difficulty: number;
  definition: string;
  inclusion_criteria: string;
  exclusion_criteria: string;
  temporal_scope: 'current' | 'as_of_date' | 'period' | 'ever';
  reference_period: string;
  proposed_countries: string[];
  source_candidates: { name: string; url: string; why: string }[];
  ambiguities: string[];
  missing_evidence: string[];
  completeness_risks: string[];
}

/**
 * Resolves free-text country names to canonical ids (exact name, translated name or alias match only).
 * Anything that does not resolve exactly is returned as unresolved so a person decides.
 */
export function resolveCountryNames(names: string[]): { ids: string[]; unresolved: string[] } {
  const index = new Map<string, string>();
  for (const c of COUNTRIES) {
    if (!c.playable) continue;
    for (const n of [c.name, ...Object.values(c.names), ...c.aliases, c.id]) index.set(normalizeSearch(n), c.id);
  }
  const ids = new Set<string>();
  const unresolved: string[] = [];
  for (const raw of names) {
    const id = index.get(normalizeSearch(raw));
    if (id) ids.add(id);
    else unresolved.push(raw);
  }
  return { ids: [...ids], unresolved };
}

const TOPIC_STATUS: Topic['status'][] = ['idea', 'researching', 'candidate_created', 'parked', 'rejected'];

async function askAi(topic: string, notes: string, groups: string[]): Promise<{ model: string; generated_at: string; candidates: AiCandidate[] }> {
  const { data, error } = await supabase.functions.invoke('discover-questions', { body: { topic, notes, groups, count: 3 } });
  if (error) {
    let code = 'ai_unavailable';
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        code = ((await ctx.json()) as { error?: string }).error ?? code;
      } catch {
        /* keep the generic code */
      }
      if (ctx.status === 404) code = 'ai_not_deployed';
    }
    throw new Error(code);
  }
  return data as { model: string; generated_at: string; candidates: AiCandidate[] };
}

const AI_ERROR: Record<string, string> = {
  ai_not_configured: 'AI suggestions are not configured: the server has no API key yet. Everything else here still works.',
  ai_not_deployed: 'AI suggestions are not set up on this server (the discovery function is not deployed). Everything else here still works.',
  ai_unavailable: 'The AI service could not be reached. Try again later; the rest of the dashboard is unaffected.',
  ai_rate_limited: 'The AI service is busy. Try again in a minute.',
  ai_refused: 'The AI declined this topic. Try different wording.',
  ai_output_invalid: 'The AI returned something unusable. Try again.',
  forbidden: 'Only admins can use AI discovery.',
};

export function DiscoveryPage() {
  const qc = useQueryClient();
  const topics = useQuery({ queryKey: ['admin', 'topics'], queryFn: adminApi.topics });
  const groups = useQuery({ queryKey: ['admin', 'groups'], queryFn: adminApi.groups });
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const lib = useQuery({ queryKey: ['admin', 'library'], queryFn: adminApi.library });
  const [groupF, setGroupF] = useState('');
  const [statusF, setStatusF] = useState('');
  const [text, setText] = useState('');
  const [sel, setSel] = useState<Topic | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const list = useMemo(
    () =>
      (topics.data ?? []).filter(
        (t) => (!groupF || t.group_id === groupF) && (!statusF || t.status === statusF) && (!text || `${t.title} ${t.notes}`.toLowerCase().includes(text.toLowerCase())),
      ),
    [topics.data, groupF, statusF, text],
  );
  const candidates = (lib.data ?? []).filter((r) => r.origin === 'ai_discovery' || r.origin === 'research' || r.status === 'ai_discovered');
  const groupName = (id: string | null) => groups.data?.find((g) => g.id === id)?.name ?? id ?? '—';

  if (topics.isLoading) return <PageSpinner />;
  if (topics.error) return <ErrorBox error={topics.error} onRetry={() => topics.refetch()} />;

  const addTopic = async () => {
    try {
      await adminApi.saveTopic(null, { title: newTitle.trim(), group_id: groupF || null, notes: '' });
      setNewTitle('');
      setMsg({ ok: true, text: 'Topic added' });
      void qc.invalidateQueries({ queryKey: ['admin', 'topics'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };

  return (
    <div className="space-y-6" data-testid="discovery">
      <ol className="grid gap-2 text-xs sm:grid-cols-5" aria-label="Discovery pipeline">
        {['Pick a topic', 'Draft wording and countries (by hand or with AI)', 'Gather sources and evidence', 'Check every country for completeness', 'Verify, then approve and publish'].map((s, i) => (
          <li key={s} className="rounded-xl bg-[var(--chip)] px-3 py-2 ring-1 ring-fg/10">
            <span className="cz-num me-1 text-[var(--primary)]">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <Msg m={msg} />
      <DiscoveryJobs groups={groups.data ?? []} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section>
          <H1>Topics</H1>
          <div className="mb-3 grid gap-2 sm:grid-cols-3">
            <input className={inputCls} placeholder="Search topics" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search topics" />
            <select className={inputCls} value={groupF} onChange={(e) => setGroupF(e.target.value)} aria-label="Filter by category group">
              <option value="">All groups</option>
              {(groups.data ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <select className={inputCls} value={statusF} onChange={(e) => setStatusF(e.target.value)} aria-label="Filter by topic status">
              <option value="">Any status</option>
              {TOPIC_STATUS.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>
          <ul className="space-y-2" data-testid="topic-list">
            {list.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setSel(t)}
                  className={`w-full rounded-xl px-3 py-2 text-start ring-1 ${sel?.id === t.id ? 'bg-[var(--primary)]/10 ring-[var(--primary)]' : 'bg-[var(--chip)] ring-fg/10 hover:ring-fg/30'}`}
                >
                  <span className="block font-semibold">{t.title}</span>
                  <span className="text-xs text-[var(--muted)]">
                    {groupName(t.group_id)} · {t.status.replace(/_/g, ' ')}
                    {t.origin === 'seed' ? ' · example idea' : ''}
                  </span>
                </button>
              </li>
            ))}
            {!list.length && <li className="text-sm text-[var(--muted)]">No topic matches.</li>}
          </ul>
          <div className="mt-3 flex gap-2">
            <input className={inputCls} placeholder="New topic, e.g. Which countries have a coastline on the Red Sea?" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} aria-label="New topic" />
            <Button size="sm" onClick={() => void addTopic()} disabled={newTitle.trim().length < 5}>
              Add
            </Button>
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">Topics are ideas only. No country list is stored with a topic; answers come from verification.</p>
        </section>
        <section>
          {sel ? (
            <TopicWorkbench key={sel.id} topic={sel} groupIds={(groups.data ?? []).map((g) => g.id)} cats={cats.data ?? []} onChanged={() => void qc.invalidateQueries({ queryKey: ['admin'] })} />
          ) : (
            <Card>
              <p className="text-sm text-[var(--muted)]">Pick a topic to draft candidates for it.</p>
            </Card>
          )}
        </section>
      </div>
      <section>
        <H1>Candidates from discovery</H1>
        {candidates.length ? (
          <ul className="space-y-2" data-testid="candidate-list">
            {candidates.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--chip)] px-3 py-2 ring-1 ring-fg/10">
                <span className="min-w-0 flex-1">{c.statement}</span>
                <span className="flex items-center gap-2">
                  <StatusBadge s={c.status} />
                  <Link className="text-sm font-semibold underline" to={c.status === 'published' ? `/admin/questions?open=${c.id}` : `/admin/questions/review/${c.id}`}>
                    review
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--muted)]">No AI candidates yet. Candidates you draft by hand appear in the Question Library as drafts.</p>
        )}
      </section>
    </div>
  );
}

function TopicWorkbench({ topic, groupIds, cats, onChanged }: { topic: Topic; groupIds: string[]; cats: { id: string; name: string; group_id: string | null }[]; onChanged: () => void }) {
  const [notes, setNotes] = useState(topic.notes);
  const [status, setStatus] = useState(topic.status);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ai, setAi] = useState<{ model: string; generated_at: string; candidates: AiCandidate[] } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const groupCats = cats.filter((c) => c.group_id === topic.group_id);
  const [draft, setDraft] = useState({
    statement: '',
    category_id: groupCats[0]?.id ?? cats[0]?.id ?? '',
    difficulty: 3,
    definition: '',
    inclusion_criteria: '',
    exclusion_criteria: '',
    temporal_scope: 'current' as AiCandidate['temporal_scope'],
    reference_period: '',
    source_name: '',
    source_url: '',
    explicit_country_ids: [] as string[],
  });
  const [aiMeta, setAiMeta] = useState<Record<string, unknown> | null>(null);

  const saveTopic = async () => {
    try {
      await adminApi.saveTopic(topic.id, { title: topic.title, group_id: topic.group_id, notes, status });
      setMsg({ ok: true, text: 'Topic saved' });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };
  const runAi = async () => {
    setAiBusy(true);
    setAiErr(null);
    try {
      setAi(await askAi(topic.title, notes, groupIds));
    } catch (e) {
      setAiErr((e as Error).message);
    } finally {
      setAiBusy(false);
    }
  };
  const applySuggestion = (c: AiCandidate, wording?: string) => {
    const { ids, unresolved } = resolveCountryNames(c.proposed_countries);
    const cat = cats.find((x) => x.group_id === c.category_group) ?? cats.find((x) => x.id === draft.category_id);
    const src = c.source_candidates[0];
    setDraft({
      statement: (wording ?? c.statement).slice(0, 220),
      category_id: cat?.id ?? draft.category_id,
      difficulty: Math.min(4, Math.max(1, Math.round(c.difficulty) || 3)),
      definition: c.definition,
      inclusion_criteria: c.inclusion_criteria,
      exclusion_criteria: c.exclusion_criteria,
      temporal_scope: c.temporal_scope,
      reference_period: c.reference_period,
      source_name: src?.name ?? '',
      source_url: src?.url?.startsWith('https://') ? src.url : '',
      explicit_country_ids: ids,
    });
    setAiMeta({ model: ai?.model, generated_at: ai?.generated_at, suggestion: c, unresolved, note: 'Unverified AI suggestion. Countries and sources must be checked.' });
  };
  const create = async () => {
    setMsg(null);
    try {
      const id = await adminApi.createCandidate(topic.id, draft, aiMeta);
      setMsg({ ok: true, text: aiMeta ? 'Candidate created as “AI discovered”. Open it to add evidence and send it to verification.' : 'Candidate created as a draft.' });
      setAiMeta(null);
      onChanged();
      return id;
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };

  return (
    <div className="space-y-4" data-testid="topic-workbench">
      <H1>{topic.title}</H1>
      <Msg m={msg} />
      <Card className="space-y-3">
        <Labeled label="Research notes (definitions to watch, sources to check)">
          <textarea className={inputCls} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Labeled>
        <div className="flex flex-wrap items-end gap-2">
          <Labeled label="Topic status">
            <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as Topic['status'])}>
              {TOPIC_STATUS.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Labeled>
          <Button size="sm" variant="secondary" onClick={() => void saveTopic()}>
            Save topic
          </Button>
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">AI suggestions</h3>
          <FeatureTag state={aiErr === 'ai_not_configured' || aiErr === 'ai_not_deployed' ? 'not_configured' : 'experimental'} />
        </div>
        <p className="text-xs text-[var(--muted)]">AI proposes wording, possible countries, sources and doubts. All of it is unverified and is never published without evidence and your approval.</p>
        <Button size="sm" onClick={() => void runAi()} disabled={aiBusy} data-testid="ai-suggest">
          {aiBusy ? <span className="cz-spinner" aria-hidden /> : null}
          {aiBusy ? 'Asking…' : 'Suggest candidates'}
        </Button>
        {aiErr && (
          <p role="alert" className="rounded-lg bg-fg/5 px-3 py-2 text-sm" data-testid="ai-error">
            {AI_ERROR[aiErr] ?? AI_ERROR.ai_unavailable}
          </p>
        )}
        {ai?.candidates.map((c, i) => {
          const { ids, unresolved } = resolveCountryNames(c.proposed_countries);
          return (
            <div key={i} className="space-y-2 rounded-xl bg-[var(--chip)] p-3 text-sm ring-1 ring-fg/10">
              <p className="font-semibold">{c.statement}</p>
              <p className="text-xs">{c.definition}</p>
              <p className="text-xs text-[var(--muted)]">
                Proposed: {ids.length} countries resolved{unresolved.length ? `, ${unresolved.length} not recognised (${unresolved.join(', ')})` : ''} · difficulty {c.difficulty}
              </p>
              {c.alternative_wordings.length > 0 && (
                <ul className="list-disc ps-5 text-xs">
                  {c.alternative_wordings.map((w) => (
                    <li key={w}>
                      {w}{' '}
                      <button type="button" className="underline" onClick={() => applySuggestion(c, w)}>
                        use this wording
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {[...c.ambiguities, ...c.completeness_risks, ...c.missing_evidence].length > 0 && (
                <ul className="list-disc ps-5 text-xs text-[var(--gold)]">
                  {[...c.ambiguities, ...c.completeness_risks, ...c.missing_evidence].map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
              {c.source_candidates.length > 0 && (
                <ul className="text-xs">
                  {c.source_candidates.map((s) => (
                    <li key={s.url}>
                      <Badge tone="warn">unchecked</Badge> {s.name}: <span className="break-all">{s.url}</span> — {s.why}
                    </li>
                  ))}
                </ul>
              )}
              <Button size="sm" variant="secondary" onClick={() => applySuggestion(c)}>
                Use as draft
              </Button>
            </div>
          );
        })}
      </Card>

      <Card className="space-y-3" data-testid="candidate-form">
        <h3 className="font-bold">Draft a candidate {aiMeta && <Badge tone="accent">from AI, unverified</Badge>}</h3>
        <Labeled label={`Statement (${draft.statement.length}/220)`}>
          <textarea className={inputCls} rows={2} maxLength={220} value={draft.statement} onChange={(e) => setDraft({ ...draft, statement: e.target.value })} data-testid="candidate-statement" />
        </Labeled>
        <div className="grid gap-3 sm:grid-cols-3">
          <Labeled label="Category">
            <select className={inputCls} value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })}>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Difficulty">
            <input type="number" min={1} max={4} className={inputCls} value={draft.difficulty} onChange={(e) => setDraft({ ...draft, difficulty: Number(e.target.value) })} />
          </Labeled>
          <Labeled label="Reference period">
            <input className={inputCls} value={draft.reference_period} onChange={(e) => setDraft({ ...draft, reference_period: e.target.value })} placeholder="e.g. as of 1 Nov 2026" />
          </Labeled>
        </div>
        <Labeled label="Definition">
          <textarea className={inputCls} rows={2} value={draft.definition} onChange={(e) => setDraft({ ...draft, definition: e.target.value })} />
        </Labeled>
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="What counts">
            <input className={inputCls} value={draft.inclusion_criteria} onChange={(e) => setDraft({ ...draft, inclusion_criteria: e.target.value })} />
          </Labeled>
          <Labeled label="What does not count">
            <input className={inputCls} value={draft.exclusion_criteria} onChange={(e) => setDraft({ ...draft, exclusion_criteria: e.target.value })} />
          </Labeled>
          <Labeled label="Source name">
            <input className={inputCls} value={draft.source_name} onChange={(e) => setDraft({ ...draft, source_name: e.target.value })} />
          </Labeled>
          <Labeled label="Source URL (https)">
            <input className={inputCls} value={draft.source_url} onChange={(e) => setDraft({ ...draft, source_url: e.target.value })} />
          </Labeled>
        </div>
        <CountrySelector value={draft.explicit_country_ids} onChange={(ids) => setDraft({ ...draft, explicit_country_ids: ids })} label="Proposed countries" testId="candidate-countries" />
        <Button onClick={() => void create()} disabled={draft.statement.trim().length < 12} data-testid="candidate-create">
          Create candidate
        </Button>
        <p className="text-xs text-[var(--muted)]">The candidate goes into the library unverified. It cannot be published until it has evidence, a confirmed complete answer set, and your approval.</p>
      </Card>
    </div>
  );
}
