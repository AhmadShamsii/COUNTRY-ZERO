// Question research: turns "a question or topic you want to add" into a reviewable candidate.
// Shared by the discovery-worker Edge Function and the tests. Pure TypeScript: the caller injects the
// AI researcher and fetch, so no Deno or Node API is used here.
//
// Discovery and verification are separate steps:
//   1. Discovery (AI): proposes the wording, and EITHER a rule over the game's own cited datasets,
//      OR a list of countries, each with a source URL and the exact sentence that supports it.
//   2. Verification (this code, no AI): every source page is fetched by the server and each quoted
//      sentence must be found on it AND name the country. Only those countries become answers; the
//      rest are kept as "uncertain". Dataset rules are resolved later by the database itself.
// The result is still only a candidate: an administrator must review and approve it.

export interface AttributeInfo {
  id: string;
  label: string;
  value_type: string;
  unit: string | null;
  reference_period: string | null;
}
export interface RegistryEntry {
  id: string;
  name: string;
  aliases: string[];
  playable: boolean;
}

export const SOURCE_TYPES = ['international_organization', 'government', 'dataset', 'company', 'sports_body', 'event_archive', 'academic', 'reference', 'news', 'other'] as const;
export const OPERATORS = ['gt', 'gte', 'lt', 'lte', 'eq', 'is_true', 'is_false', 'contains'] as const;

export interface AiPlan {
  kind: 'dataset_rule' | 'evidence_set' | 'not_suitable';
  statement: string;
  definition: string;
  inclusion_criteria: string;
  exclusion_criteria: string;
  temporal_scope: 'current' | 'as_of_date' | 'period' | 'ever';
  reference_period: string;
  category_group: string;
  difficulty: number;
  rule?: { attribute: string; operator: string; value?: number | string | null } | null;
  countries?: { name: string; source_url: string; excerpt: string }[];
  sources?: { name: string; url: string; source_type: string }[];
  ambiguities: string[];
  reason_not_suitable?: string;
}

export interface Researcher {
  model: string;
  plan(topic: string, ctx: { attributes: AttributeInfo[]; groups: string[] }): Promise<AiPlan>;
  proposeTopics(prompt: string, ctx: { group: string | null; count: number; existing: string[] }): Promise<string[]>;
}

/** A failure that will not go away by retrying (e.g. the topic is not suitable). */
export class PermanentError extends Error {}

// ---------------------------------------------------------------- text helpers
export function normalizeText(s: string) {
  return s
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”«»„]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** The quoted sentence must appear on the page (after normalising spacing, quotes and accents). */
export function excerptFound(pageText: string, excerpt: string) {
  const e = normalizeText(excerpt).replace(/^["']|["']$/g, '').replace(/\.\.\.|…/g, ' ').trim();
  if (e.length < 12) return false;
  return normalizeText(pageText).includes(e);
}

export function namesFor(c: RegistryEntry) {
  return [c.name, ...c.aliases].map(normalizeText).filter((n) => n.length >= 3);
}
export function resolveName(name: string, registry: RegistryEntry[]): string | null {
  const n = normalizeText(name);
  const hit = registry.find((c) => c.playable && (c.id.toLowerCase() === n || namesFor(c).includes(n)));
  return hit?.id ?? null;
}

// ---------------------------------------------------------------- source checks
/** Refuses non-https URLs and obvious private / local hosts so a candidate cannot make the server fetch internal addresses. */
export function safeUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':') || !h.includes('.')) return null;
  return u;
}

export type SourceCheck = { url: string; status: 'ok' | 'unavailable' | 'blocked'; http?: number; text?: string };

export async function fetchSource(raw: string, fetchFn: typeof fetch, timeoutMs = 10_000, maxBytes = 3_000_000): Promise<SourceCheck> {
  const u = safeUrl(raw);
  if (!u) return { url: raw, status: 'blocked' };
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchFn(u.toString(), { signal: ctrl.signal, redirect: 'follow', headers: { Accept: 'text/html,text/plain;q=0.9,*/*;q=0.1', 'User-Agent': 'CountryZeroSourceCheck/1.0' } });
      if (res.status >= 500 && attempt === 0) continue;
      if (!res.ok) return { url: raw, status: 'unavailable', http: res.status };
      const type = res.headers.get('content-type') ?? '';
      if (!/text\/|json|xml/.test(type)) return { url: raw, status: 'unavailable', http: res.status };
      const body = (await res.text()).slice(0, maxBytes);
      return { url: raw, status: 'ok', http: res.status, text: /html|xml/.test(type) ? htmlToText(body) : body };
    } catch {
      if (attempt === 0) continue;
      return { url: raw, status: 'unavailable' };
    } finally {
      clearTimeout(timer);
    }
  }
  return { url: raw, status: 'unavailable' };
}

// ---------------------------------------------------------------- research one topic
export interface CandidatePayload {
  kind: 'dataset_rule' | 'evidence_set';
  statement: string;
  definition: string;
  inclusion_criteria: string;
  exclusion_criteria: string;
  temporal_scope: string;
  reference_period: string;
  category_group: string;
  difficulty: number;
  rule?: { attribute: string; operator: string; value?: number | string };
  verified_country_ids: string[];
  unverified_country_ids: string[];
  evidence: { url: string; source_name: string; source_type: string; excerpt: string; country_ids: string[]; check: 'found' | 'not_found' | 'unavailable' | 'blocked' }[];
  source_name: string;
  source_url: string;
  ai: Record<string, unknown>;
}

const clip = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);

export async function researchTopic(
  topic: string,
  deps: { researcher: Researcher; fetchFn: typeof fetch; registry: RegistryEntry[]; attributes: AttributeInfo[]; groups: string[]; maxSources?: number },
): Promise<CandidatePayload> {
  const plan = await deps.researcher.plan(topic, { attributes: deps.attributes, groups: deps.groups });
  if (plan.kind === 'not_suitable') throw new PermanentError(`not_suitable: ${clip(plan.reason_not_suitable, 200)}`);
  const statement = clip(plan.statement, 220);
  if (statement.length < 12) throw new PermanentError('statement_invalid');
  const base = {
    statement,
    definition: clip(plan.definition, 1000),
    inclusion_criteria: clip(plan.inclusion_criteria, 1000),
    exclusion_criteria: clip(plan.exclusion_criteria, 1000),
    temporal_scope: ['current', 'as_of_date', 'period', 'ever'].includes(plan.temporal_scope) ? plan.temporal_scope : 'current',
    reference_period: clip(plan.reference_period, 100),
    category_group: deps.groups.includes(plan.category_group) ? plan.category_group : 'other',
    difficulty: Math.min(5, Math.max(1, Math.round(Number(plan.difficulty) || 3))),
  };
  const aiBase = { model: deps.researcher.model, generated_at: new Date().toISOString(), topic: clip(topic, 500), ambiguities: (plan.ambiguities ?? []).map((a) => clip(a, 300)).slice(0, 10) };

  if (plan.kind === 'dataset_rule') {
    const r = plan.rule;
    const attr = deps.attributes.find((a) => a.id === r?.attribute);
    if (!r || !attr) throw new PermanentError('attribute_unknown');
    if (!(OPERATORS as readonly string[]).includes(r.operator)) throw new PermanentError('operator_invalid');
    const needsValue = !['is_true', 'is_false'].includes(r.operator);
    if (needsValue && (r.value === undefined || r.value === null || (attr.value_type === 'number' && !Number.isFinite(Number(r.value))))) throw new PermanentError('rule_value_invalid');
    const rule = needsValue ? { attribute: attr.id, operator: r.operator, value: attr.value_type === 'number' ? Number(r.value) : String(r.value) } : { attribute: attr.id, operator: r.operator };
    return {
      ...base,
      kind: 'dataset_rule',
      reference_period: attr.reference_period ?? base.reference_period,
      rule,
      verified_country_ids: [],
      unverified_country_ids: [],
      evidence: [],
      source_name: '',
      source_url: '',
      ai: { ...aiBase, answers: 'computed by the database from the cited dataset', plan_kind: 'dataset_rule' },
    };
  }

  // Evidence set: verify every quoted sentence against the live page.
  const countries = (plan.countries ?? []).slice(0, 120);
  const sourceMeta = new Map((plan.sources ?? []).map((s) => [s.url, s]));
  const urls = [...new Set(countries.map((c) => c.source_url))].slice(0, deps.maxSources ?? 15);
  const pages = new Map<string, SourceCheck>();
  for (const url of urls) pages.set(url, await fetchSource(url, deps.fetchFn));
  const verified = new Set<string>();
  const unverified = new Set<string>();
  const unresolved: string[] = [];
  const evidence: CandidatePayload['evidence'] = [];
  for (const c of countries) {
    const id = resolveName(c.name, deps.registry);
    if (!id) {
      unresolved.push(clip(c.name, 80));
      continue;
    }
    const page = pages.get(c.source_url);
    const entry = deps.registry.find((x) => x.id === id)!;
    let check: CandidatePayload['evidence'][number]['check'] = page ? (page.status === 'ok' ? 'not_found' : page.status) : 'unavailable';
    if (page?.status === 'ok' && excerptFound(page.text!, c.excerpt) && namesFor(entry).some((n) => normalizeText(c.excerpt).includes(n))) check = 'found';
    if (check === 'found') verified.add(id);
    else unverified.add(id);
    const meta = sourceMeta.get(c.source_url);
    evidence.push({
      url: clip(c.source_url, 600),
      source_name: clip(meta?.name || safeUrl(c.source_url)?.hostname || 'Source', 200),
      source_type: (SOURCE_TYPES as readonly string[]).includes(meta?.source_type ?? '') ? meta!.source_type : 'other',
      excerpt: clip(c.excerpt, 2000),
      country_ids: [id],
      check,
    });
  }
  for (const id of verified) unverified.delete(id);
  const first = evidence.find((e) => e.check === 'found');
  return {
    ...base,
    kind: 'evidence_set',
    verified_country_ids: [...verified].sort(),
    unverified_country_ids: [...unverified].sort(),
    evidence,
    source_name: first?.source_name ?? '',
    source_url: first?.url ?? '',
    ai: {
      ...aiBase,
      plan_kind: 'evidence_set',
      unresolved,
      sources_checked: [...pages.values()].map((p) => ({ url: p.url, status: p.status, http: p.http ?? null })),
      proposed_count: countries.length,
      verified_count: verified.size,
    },
  };
}

// ---------------------------------------------------------------- job items
export interface JobItem {
  id: number;
  job_id: number;
  kind: 'propose' | 'research';
  topic: string;
}
export interface JobStore {
  job(jobId: number): Promise<{ category_group: string | null; batch_size: number }>;
  existingStatements(): Promise<string[]>;
  storeCandidate(itemId: number, payload: CandidatePayload): Promise<string>;
  complete(itemId: number, r: { ok: boolean; error?: string; permanent?: boolean; questionId?: string; newTopics?: string[] }): Promise<string>;
}

/** Processes one claimed item and records the outcome. Returns only ids and statuses. */
export async function processItem(
  item: JobItem,
  store: JobStore,
  deps: { researcher: Researcher; fetchFn: typeof fetch; registry: RegistryEntry[]; attributes: AttributeInfo[]; groups: string[] },
) {
  try {
    if (item.kind === 'propose') {
      const job = await store.job(item.job_id);
      const topics = await deps.researcher.proposeTopics(item.topic, { group: job.category_group, count: job.batch_size, existing: await store.existingStatements() });
      const status = await store.complete(item.id, { ok: true, newTopics: topics.map((t) => clip(t, 500)).filter((t) => t.length >= 3) });
      return { id: item.id, status, topics: topics.length };
    }
    const payload = await researchTopic(item.topic, deps);
    const questionId = await store.storeCandidate(item.id, payload);
    const status = await store.complete(item.id, { ok: true, questionId });
    return { id: item.id, status, question_id: questionId };
  } catch (e) {
    const permanent = e instanceof PermanentError;
    const error = clip(e instanceof Error ? e.message : 'research_failed', 300);
    const status = await store.complete(item.id, { ok: false, error, permanent });
    return { id: item.id, status, error };
  }
}
