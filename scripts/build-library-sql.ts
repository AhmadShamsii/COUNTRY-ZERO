/**
 * Builds hosted SQL files that load researched questions into the initial library (the first 600).
 *
 *   pnpm tsx scripts/build-library-sql.ts [outDir]
 *
 * Input: data/library/initial/<category>.json, one array of researched questions per category, in the compact form
 * described in scripts/lib/compactQuestion.ts (expanded to the format below).
 * Output: numbered files under 95 KB each, safe to paste into the Supabase SQL Editor. Questions are loaded with
 * research_load(): their sources start as "not checked" and the database's background job fetches every
 * page and confirms the excerpt and every listed country itself. Nothing in these files can mark a source as checked.
 *
 * The script refuses data that could never pass: unknown or non-playable country codes, fewer than two sources on
 * different sites, a source that does not cover every answer, duplicate topics, or more questions than a category
 * may have in the first 600.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { loadRegistry } from './lib/load';
import { expandCompact, type CompactQuestion } from './lib/compactQuestion';

export interface ResearchedEvidence {
  source_name: string;
  url: string;
  source_type: 'international_organization' | 'government' | 'dataset' | 'company' | 'sports_body' | 'event_archive' | 'academic' | 'reference' | 'news' | 'other';
  /** A short phrase copied exactly from the page (optional; empty skips the excerpt check). */
  excerpt: string;
  country_ids: string[];
  stance: 'lists_all' | 'supports';
  accessed_on?: string;
}

export interface ResearchedQuestion {
  statement: string;
  difficulty: 1 | 2 | 3 | 4;
  definition: string;
  inclusion_criteria: string;
  exclusion_criteria: string;
  explanation?: string;
  explicit_country_ids: string[];
  topic_key: string;
  reference_period: string;
  freshness_class: 'static' | 'stable' | 'periodic' | 'volatile' | 'historical';
  data_reference_year?: number;
  update_interval_months?: number;
  temporal_scope?: 'current' | 'as_of_date' | 'period' | 'ever';
  final_world?: boolean;
  final_continents?: string[];
  source_name: string;
  source_organization: string;
  source_url: string;
  research?: Record<string, unknown>;
  evidence: ResearchedEvidence[];
}

/** Per-part targets (each of the six parts holds 100: the same split as every future batch). */
export const PART_TARGETS: Record<string, number> = {
  geography: 14, wildlife: 10, history: 9, science_space: 8, culture_heritage: 8, food_agriculture: 7, sports: 7, music_film: 6,
  technology: 6, landmarks: 6, organizations: 5, transport: 4, festivals: 4, energy: 3, unusual: 2, economy: 1,
};
const AUTHORITATIVE = new Set(['international_organization', 'government', 'dataset', 'sports_body', 'event_archive', 'academic', 'company']);
const MAX_FILE = 95_000;

const ROOT = resolve(import.meta.dirname, '..');
const DIR = join(ROOT, 'data/library/initial');

export function validate(cat: string, q: ResearchedQuestion, playable: Set<string>, known: Set<string>): string[] {
  const err: string[] = [];
  const ids = q.explicit_country_ids;
  if (!q.statement || q.statement.length > 220) err.push('statement missing or longer than 220 characters');
  if (![1, 2, 3, 4].includes(q.difficulty)) err.push('difficulty must be 1..4');
  if ((q.inclusion_criteria ?? '').trim().length < 20) err.push('inclusion_criteria under 20 characters');
  if ((q.exclusion_criteria ?? '').trim().length < 10) err.push('exclusion_criteria under 10 characters');
  if (/\b(famous|known for|strong|beautiful|a lot|many|popular|best|great|important)\b/i.test(q.statement)) err.push('vague wording in statement');
  if (new Set(ids).size !== ids.length) err.push('duplicate country ids');
  for (const id of ids) {
    if (!known.has(id)) err.push(`unknown country id ${id}`);
    else if (!playable.has(id)) err.push(`non-playable country ${id}`);
  }
  if (ids.length < 2 || ids.length > 117) err.push(`${ids.length} answers: needs 2..117`);
  if (!/^https:\/\//.test(q.source_url)) err.push('source_url must be https');
  if (!['static', 'stable', 'historical'].includes(q.freshness_class) && !(q.data_reference_year && q.update_interval_months)) {
    err.push('dynamic questions need data_reference_year and update_interval_months');
  }
  if ((q.final_world || (q.final_continents ?? []).length) && q.difficulty < 3) err.push('final-round flags need difficulty 3 or 4');
  const ev = q.evidence ?? [];
  const hosts = new Set(ev.map((e) => new URL(e.url).hostname));
  if (ev.length < 2 || hosts.size < 2) err.push('needs at least two sources on different sites');
  if (!ev.some((e) => AUTHORITATIVE.has(e.source_type))) err.push('needs at least one authoritative source type');
  for (const e of ev) {
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(e.url)) err.push(`bad url ${e.url}`);
    if (e.stance === 'lists_all' && !ids.every((id) => e.country_ids.includes(id))) err.push(`lists_all source ${e.url} misses answers`);
  }
  for (const id of ids) {
    if (!ev.some((e) => (e.stance === 'lists_all' ? ids.every((x) => e.country_ids.includes(x)) : e.country_ids.includes(id)))) err.push(`no source supports ${id}`);
  }
  if (!PART_TARGETS[cat]) err.push(`unknown category ${cat}`);
  return err;
}

const lit = (s: string) => `$cz$${s}$cz$`;

/** Reads every category file (compact form), validates it and returns the problems and the per-category items. */
export function readLibrary(registry = loadRegistry()) {
  const known = new Set(registry.map((c) => c.id));
  const playable = new Set(registry.filter((c) => c.playable).map((c) => c.id));
  if (!existsSync(DIR)) throw new Error(`No research data in ${DIR}`);
  const topics = new Set<string>();
  const problems: string[] = [];
  const byCategory: [string, CompactQuestion[]][] = [];
  for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
    const cat = f.replace(/\.json$/, '');
    const list = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as CompactQuestion[];
    if (list.length > PART_TARGETS[cat] * 6 * 1.5) problems.push(`${cat}: ${list.length} questions is far above the 600-question target`);
    list.forEach((c, i) => {
      const q = expandCompact(c);
      const key = q.topic_key.toLowerCase();
      const errs = validate(cat, q, playable, known);
      if (topics.has(key)) errs.push(`duplicate topic_key ${key}`);
      topics.add(key);
      if (errs.length) problems.push(`${cat}[${i}] ${q.topic_key}: ${errs.join('; ')}`);
    });
    byCategory.push([cat, list]);
  }
  return { problems, byCategory };
}

/** SQL statements that load the given items (compact form) with research_load(), about 40 KB each. */
export function loadStatements(byCategory: [string, CompactQuestion[]][]): string[] {
  const statements: string[] = [];
  for (const [cat, list] of byCategory) {
    let chunk: object[] = [];
    const flush = () => {
      if (chunk.length) statements.push(`select public.research_load(${lit(JSON.stringify(chunk))}::jsonb);`);
      chunk = [];
    };
    for (const c of list) {
      chunk.push({ c: cat, ...c });
      if (JSON.stringify(chunk).length > 40_000) flush();
    }
    flush();
  }
  return statements;
}

function main() {
  const outDir = resolve(process.argv[2] ?? '/mnt/project-files/question-library/research');
  const { problems, byCategory } = readLibrary();
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  // research_load() puts each question in the first initial part whose category still has room, so file order matters.
  const statements = loadStatements(byCategory);
  mkdirSync(outDir, { recursive: true });
  const files: string[][] = [[]];
  let size = 0;
  for (const s of statements) {
    if (size + s.length > MAX_FILE && files[files.length - 1].length) {
      files.push([]);
      size = 0;
    }
    files[files.length - 1].push(s);
    size += s.length + 1;
  }
  files.forEach((body, i) => {
    const name = `research-${String(i + 1).padStart(2, '0')}-of-${String(files.length).padStart(2, '0')}.sql`;
    writeFileSync(
      join(outDir, name),
      [
        `-- Country Zero: researched questions, file ${i + 1} of ${files.length}. Generated by scripts/build-library-sql.ts.`,
        '-- Sources start as not checked; the database checks every page itself in the background.',
        ...body,
        `select count(*) as questions_loaded from public.questions where batch_id is not null;`,
        '',
      ].join('\n'),
    );
    console.log(`${name}: ${body.length} statements`);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) main();
