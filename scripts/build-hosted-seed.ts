/**
 * Builds a compact version of the development seed for a hosted Supabase project,
 * split into chunks small enough to run through a SQL console or the Supabase
 * MCP `execute_sql` tool (no direct database connection needed).
 *
 * Each chunk is a self-contained SQL statement that decodes a JSON payload on the
 * server and inserts rows with the same columns as supabase/seed.sql. Questions are
 * published through publish_question_internal() and challenges through
 * save_challenge_internal(), exactly like the local seed.
 *
 * Usage: pnpm tsx scripts/build-hosted-seed.ts [outDir]   (default: supabase/hosted-seed)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATEGORIES, SEED_QUESTIONS } from '../data/questions/seed-questions';
import { loadFacts, loadRegistry, seedExplicitIds, SOURCE_QUALITY } from './lib/load';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, process.argv[2] ?? 'supabase/hosted-seed');
mkdirSync(OUT, { recursive: true });
const dollar = (s: string) => {
  if (s.includes('$j$')) throw new Error('payload contains delimiter');
  return `$j$${s}$j$`;
};
const files: string[] = [];
const emit = (name: string, sql: string) => {
  writeFileSync(resolve(OUT, name), sql + '\n');
  files.push(`${name} ${sql.length}`);
};

const registry = loadRegistry();
const { facts, sources, attributes, retrievedAt } = loadFacts();
const playable = registry.filter((c) => c.playable).map((c) => c.id);

// 01: categories, sources, attributes
emit(
  '01-meta.sql',
  `with p as (select ${dollar(JSON.stringify({ c: CATEGORIES.map((c) => [c.id, c.name.en, c.name]), s: sources.map((s: any) => [s.id, s.name, s.organization, s.url, s.dataset, s.license]), a: attributes.map((a: any) => [a.id, a.label, a.valueType, a.unit, a.referencePeriod, a.sourceId, a.description]), r: retrievedAt }))}::jsonb j),
c as (insert into public.question_categories (id, name, names) select x->>0, x->>1, x->2 from p, jsonb_array_elements(j->'c') x on conflict (id) do nothing returning 1),
s as (insert into public.data_sources (id, name, organization, url, dataset, license, retrieved_at) select x->>0, x->>1, x->>2, x->>3, x->>4, x->>5, (j->>'r')::date from p, jsonb_array_elements(j->'s') x on conflict (id) do nothing returning 1)
select (select count(*) from c) cats, (select count(*) from s) sources;
with p as (select ${dollar(JSON.stringify(attributes.map((a: any) => [a.id, a.label, a.valueType, a.unit, a.referencePeriod, a.sourceId, a.description])))}::jsonb j)
insert into public.fact_attributes (id, label, value_type, unit, reference_period, source_id, description) select x->>0, x->>1, x->>2, x->>3, x->>4, x->>5, x->>6 from p, jsonb_array_elements(j) x on conflict (id) do nothing;`,
);

// 02..: countries (names in every language; aliases are client-side only)
const rows = registry.map((e) => [
  e.id, e.iso2, e.isoNumeric, e.name, Object.fromEntries(Object.entries(e.names).filter(([l]) => l !== 'en')), e.continent, e.entityType, e.playable ? 1 : 0,
  e.exclusion?.code ?? null, e.exclusion ? [e.exclusion.sovereign, e.exclusion.note].filter(Boolean).join(' — ') || null : null, e.geometryId, e.featureId,
]);
const half = Math.ceil(rows.length / 2);
[rows.slice(0, half), rows.slice(half)].forEach((part, i) =>
  emit(
    `0${2 + i}-countries.sql`,
    `with p as (select ${dollar(JSON.stringify(part))}::jsonb j)
insert into public.countries (id, iso2, iso_numeric, name, names, aliases, continent, entity_type, playable, exclusion_code, exclusion_note, geometry_id, feature_id)
select x->>0, x->>1, x->>2, x->>3, jsonb_build_object('en', x->>3) || (x->4), '{}', (x->>5)::public.continent_group, (x->>6)::public.entity_type, (x->>7)::int = 1, x->>8, x->>9, x->>10, (x->>11)::int
from p, jsonb_array_elements(j) x on conflict (id) do nothing;`,
  ),
);

// 04..: facts, per attribute with default source/year and per-country exceptions
const byAttr = new Map<string, { t: string; d: Record<string, unknown> }>();
const vt = new Map(attributes.map((a: any) => [a.id, a.valueType as string]));
for (const [cid, rec] of Object.entries(facts)) for (const [attr, f] of Object.entries(rec)) {
  if (!byAttr.has(attr)) byAttr.set(attr, { t: vt.get(attr)!, d: {} });
  byAttr.get(attr)!.d[cid] = f;
}
const groups: unknown[] = [];
for (const [attr, { t, d }] of byAttr) {
  const counts = new Map<string, number>();
  for (const f of Object.values(d) as any[]) counts.set(`${f.src}|${f.year}`, (counts.get(`${f.src}|${f.year}`) ?? 0) + 1);
  const [def] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split('|');
  const defYear = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split('|')[1];
  const v: Record<string, unknown> = {};
  for (const [cid, f] of Object.entries(d) as [string, any][]) {
    const val = t === 'list' ? (f.v as string[]).join('|') : t === 'boolean' ? (f.v ? 1 : 0) : f.v;
    v[cid] = f.src === def && String(f.year) === defYear ? val : [val, f.src, f.year];
  }
  groups.push([attr, t, def, defYear === 'null' ? null : Number(defYear), v]);
}
const factSql = (part: unknown[]) => `with p as (select ${dollar(JSON.stringify(part))}::jsonb j),
g as (select x->>0 attr, x->>1 t, x->>2 src, (x->>3)::int yr, x->4 v from p, jsonb_array_elements(j) x),
r as (select g.attr, g.t, e.key cid, case when jsonb_typeof(e.value) = 'array' then e.value->0 else e.value end val,
             case when jsonb_typeof(e.value) = 'array' then e.value->>1 else g.src end src,
             case when jsonb_typeof(e.value) = 'array' then (e.value->>2)::int else g.yr end yr
      from g, jsonb_each(g.v) e)
insert into public.country_facts (country_id, attribute_id, value_num, value_bool, value_list, source_id, reference_year)
select cid, attr, case when t = 'number' then (val#>>'{}')::numeric end, case when t = 'boolean' then (val#>>'{}')::int = 1 end,
       case when t = 'list' then case when val#>>'{}' = '' then '{}'::text[] else string_to_array(val#>>'{}', '|') end end, src, yr
from r on conflict do nothing;`;
let chunk: unknown[] = [];
let n = 4;
for (const g of groups) {
  chunk.push(g);
  if (JSON.stringify(chunk).length > 30000) {
    emit(`${String(n++).padStart(2, '0')}-facts.sql`, factSql(chunk));
    chunk = [];
  }
}
if (chunk.length) emit(`${String(n++).padStart(2, '0')}-facts.sql`, factSql(chunk));

// questions (same columns/values as build-seed-sql.ts), then publish through the admin path
const srcById = new Map(sources.map((s: any) => [s.id, s]));
const attrById = new Map(attributes.map((a: any) => [a.id, a]));
const qs = SEED_QUESTIONS.map((q) => {
  const s: any = srcById.get(q.sourceId);
  const attr: any = q.rule ? attrById.get(q.rule.attribute) : null;
  const explicit = q.explicitFrom && q.explicitFrom.attribute !== '__none__' ? seedExplicitIds(q, facts, playable) : [];
  const definition = attr
    ? `${attr.description} Rule: ${attr.label} ${q.rule!.operator} ${q.rule!.value ?? ''}${attr.unit ? ' ' + attr.unit : ''}.`
    : q.explicitFrom?.attribute === '__none__'
      ? 'Countries that maintain a formal territorial claim in Antarctica (claims frozen under the Antarctic Treaty). Requires manual verification.'
      : `Countries listed in the ${s.name} (${q.explicitFrom!.attribute}). Explicit set copied from the dataset.`;
  const none = q.explicitFrom?.attribute === '__none__';
  const referencePeriod = q.referencePeriod ?? attr?.referencePeriod ?? '';
  return {
    k: q.key, st: q.status, s: q.statement, c: q.category, d: q.difficulty, r: q.rule ?? null, e: explicit.join(' '),
    df: definition, ex: `Source: ${s.organization}${referencePeriod ? ` (${referencePeriod})` : ''}. ${attr ? attr.description : ''}`.trim(),
    sn: none ? '' : s.name, so: s.organization, su: none ? '' : (s.url ?? s.repository ?? ''), sd: s.dataset, rp: referencePeriod, vn: q.verificationNotes, f: q.family, l: q.leakage,
    sq: SOURCE_QUALITY[q.sourceId] ?? 1, di: !!q.isDisputed, ac: !!(q.explicitFrom && !none), fx: !!q.isFixture,
  };
});
const qSql = (part: unknown[]) => `with p as (select ${dollar(JSON.stringify(part))}::jsonb j)
insert into public.questions (seed_key, status, verification_level, statement, statement_i18n, category_id, difficulty, answer_type, rule, explicit_country_ids, definition, explanation, source_name, source_organization, source_url, source_dataset, reference_period, retrieval_date, verification_notes, family, leakage_risk, source_quality, is_disputed, answer_complete, is_fixture)
select x->>'k', (x->>'st')::public.question_status, case when x->>'st' = 'automatically_verified' then 'automatic' end, x->'s'->>'en', x->'s', x->>'c', (x->>'d')::int,
  (case when jsonb_typeof(x->'r') = 'object' then 'attribute_rule' else 'explicit_country_set' end)::public.answer_type, case when jsonb_typeof(x->'r') = 'object' then x->'r' end,
  case when x->>'e' = '' then '{}'::text[] else string_to_array(x->>'e', ' ') end, x->>'df', x->>'ex', x->>'sn', x->>'so', x->>'su', x->>'sd', x->>'rp', ${`'${retrievedAt}'`}::date, x->>'vn', x->>'f',
  (x->>'l')::public.leakage_risk, (x->>'sq')::int, (x->>'di')::boolean, (x->>'ac')::boolean, (x->>'fx')::boolean
from p, jsonb_array_elements(j) x on conflict (seed_key) do nothing;`;
let qc: unknown[] = [];
for (const q of qs) {
  qc.push(q);
  if (JSON.stringify(qc).length > 30000) {
    emit(`${String(n++).padStart(2, '0')}-questions.sql`, qSql(qc));
    qc = [];
  }
}
if (qc.length) emit(`${String(n++).padStart(2, '0')}-questions.sql`, qSql(qc));
emit(`${String(n++).padStart(2, '0')}-publish.sql`, `select count(public.publish_question_internal(id, null)) published from public.questions where status = 'automatically_verified' and current_version = 0;`);

// challenges: re-encode supabase/seed-challenges.sql compactly (same generator output)
const ch = readFileSync(resolve(ROOT, 'supabase/seed-challenges.sql'), 'utf8');
const days: unknown[] = [];
let cur: { o: number; c: unknown[] } | null = null;
for (const line of ch.split('\n')) {
  const d = line.match(/d := current_date \+ \((-?\d+)\);/);
  if (d) {
    cur = { o: Number(d[1]), c: [] };
    days.push(cur);
    continue;
  }
  const m = line.match(/'mode', '(\w+)', 'continent', (?:'(\w+)'|null), 'hidden_country_id', '(\w+)', 'seed', '([^']+)', 'generator_version', '([^']+)', 'score', ([-\d.e]+), 'question_version_ids', jsonb_build_array\((.*)\)\), null\);/);
  if (m && cur) {
    const keys = [...m[7].matchAll(/q\.seed_key = '([^']+)'/g)].map((x) => x[1]);
    cur.c.push([m[1], m[2] ?? null, m[3], m[4], m[5], Number(m[6]), keys.join(' ')]);
  }
}
const chSql = (part: unknown[]) => `do $do$
declare p jsonb := ${dollar(JSON.stringify(part))}::jsonb; d jsonb; c jsonb; v_date date; v_id uuid; v_slot int;
begin
  for d in select * from jsonb_array_elements(p) loop
    v_date := current_date + (d->>0)::int;
    insert into public.schedule_days (schedule_date, notes) values (v_date, 'Development schedule (generated)') on conflict do nothing;
    if exists (select 1 from public.schedule_slots where schedule_date = v_date) then continue; end if;
    v_slot := 0;
    for c in select * from jsonb_array_elements(d->1) loop
      v_id := public.save_challenge_internal(jsonb_build_object('mode', c->>0, 'continent', c->>1, 'hidden_country_id', c->>2, 'seed', c->>3, 'generator_version', c->>4, 'score', (c->>5)::numeric,
        'question_version_ids', (select jsonb_agg(v.id order by k.o) from unnest(string_to_array(c->>6, ' ')) with ordinality k(key, o)
          join public.questions q on q.seed_key = k.key join public.question_versions v on v.question_id = q.id and v.version = q.current_version)), null);
      v_slot := v_slot + 1;
      insert into public.schedule_slots (schedule_date, slot, challenge_id) values (v_date, v_slot, v_id);
    end loop;
    perform public.publish_schedule_internal(v_date);
  end loop;
end $do$;`;
const compact = days.map((d: any) => [d.o, d.c]);
for (let i = 0; i < compact.length; i += 11) emit(`${String(n++).padStart(2, '0')}-challenges.sql`, chSql(compact.slice(i, i + 11)));
console.log(files.join('\n'));
