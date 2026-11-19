/**
 * Builds one SQL file that upgrades the hosted database (already at migration 8) to the identity and
 * question-intelligence upgrade: migration 9 only. Runs as one transaction in the Supabase SQL Editor.
 * Nothing is deleted: new tables, columns, functions and seed rows (category groups, new categories,
 * 12 example topics without answers) are added; existing categories are mapped into groups.
 *
 * Usage: pnpm tsx scripts/build-hosted-intel-update.ts <out.sql>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const out = process.argv[2];
if (!out) throw new Error('usage: build-hosted-intel-update.ts <out.sql>');
const name = '20261120000009_identity_question_intel.sql';
const mig = readFileSync(resolve(ROOT, 'supabase/migrations', name), 'utf8');

const parts = [
  '-- Country Zero: hosted update for the identity upgrade and question intelligence (migration 9).',
  '-- Paste the whole file into Supabase > SQL Editor and press Run (choose "Run without RLS" if asked; the migration manages RLS itself).',
  '-- It runs as one transaction: if anything fails, nothing changes.',
  'begin;',
  `-- ===== ${name}`,
  mig,
  '-- ===== record migration',
  `insert into supabase_migrations.schema_migrations (version, name) values ('20261120000009', 'identity_question_intel') on conflict do nothing;`,
  'commit;',
  "notify pgrst, 'reload schema';",
  `-- Check: groups, categories per group, topics, and that no question changed status.
select (select count(*) from public.question_category_groups) groups,
  (select count(*) from public.question_categories where group_id is null) categories_without_group,
  (select count(*) from public.question_topics) topics,
  (select jsonb_object_agg(status, n) from (select status, count(*) n from public.questions group by status) x) questions_by_status;`,
];
const sql = parts.join('\n\n').replace(/\$\$/g, '$fn$');
if (/\[\d+:\w+\]/.test(sql)) throw new Error('array slice syntax breaks the SQL Editor splitter');
writeFileSync(out, sql + '\n');
console.log(`wrote ${out} (${sql.length} bytes, ${sql.split('\n').length} lines)`);
