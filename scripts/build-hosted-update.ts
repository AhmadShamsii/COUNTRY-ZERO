/**
 * Builds one SQL file that upgrades an existing hosted database to the redesign:
 * migration 7 (idempotent), migration 8, the new World schedule (3 World challenges per day) for
 * dates that have no attempts yet, and the Continents pool. Runs as one transaction in the Supabase SQL Editor.
 * Nothing is deleted except schedule slots of dates nobody has played; played dates and all attempts are kept.
 *
 * Usage: pnpm tsx scripts/build-hosted-update.ts <out.sql>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseChallengeSeed, poolSql, scheduleSql } from './lib/challenge-seed';

const ROOT = resolve(import.meta.dirname, '..');
const out = process.argv[2];
if (!out) throw new Error('usage: build-hosted-update.ts <out.sql>');
const mig = (name: string) => readFileSync(resolve(ROOT, 'supabase/migrations', name), 'utf8');
const parsed = parseChallengeSeed(resolve(ROOT, 'supabase/seed-challenges.sql'));

const parts = [
  '-- Country Zero: hosted update for the gameplay / guest mode / rules redesign.',
  '-- Paste the whole file into Supabase > SQL Editor and press Run (choose "Run without RLS" if asked; the migration manages RLS itself).',
  '-- It runs as one transaction: if anything fails, nothing changes.',
  'begin;',
  '-- ===== 20261118000007_trigger_search_path.sql',
  mig('20261118000007_trigger_search_path.sql'),
  '-- ===== 20261119000008_guest_modes_reports.sql',
  mig('20261119000008_guest_modes_reports.sql'),
  '-- ===== World schedule: 3 World challenges per day (dates that already have attempts are kept as they are)',
  scheduleSql(parsed.days, true),
  '-- ===== Continents pool (unscheduled, published; skipped if already present)',
  poolSql(parsed.pool),
  '-- ===== record migrations',
  `insert into supabase_migrations.schema_migrations (version, name) values
  ('20261118000007', 'trigger_search_path'), ('20261119000008', 'guest_modes_reports')
on conflict do nothing;`,
  'commit;',
  `-- Check: World challenges scheduled per date from today on (expect 3), and the Continents pool size per continent.
select (select count(*) from public.schedule_slots s join public.challenges c on c.id = s.challenge_id where s.schedule_date > current_date and c.mode = 'world') world_slots_after_today,
  (select count(*) from public.schedule_slots s join public.challenges c on c.id = s.challenge_id where s.schedule_date > current_date and c.mode = 'continent') continent_slots_after_today,
  (select jsonb_object_agg(continent, n) from (select continent, count(*) n from public.challenges where mode = 'continent' and status = 'published' group by continent) x) continent_pool,
  (select value from public.game_config where key = 'world_mistake_budget') world_points;`,
];
const sql = parts.join('\n\n').replace(/\$\$/g, '$fn$');
if (/\[\d+:\w+\]/.test(sql)) throw new Error('array slice syntax breaks the SQL Editor splitter');
writeFileSync(out, sql + '\n');
console.log(`wrote ${out} (${sql.length} bytes, ${sql.split('\n').length} lines; ${parsed.days.length} days, ${parsed.pool.length} pool challenges)`);
