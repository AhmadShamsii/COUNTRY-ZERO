/**
 * Exports the live question pool for the Reddit app (reddit/src/server/data/pool.json).
 * The Reddit app can't reach Supabase (Reddit doesn't allow fetching a personal database), so it carries a snapshot of
 * the published questions and generates its own daily puzzles from it with the same engine as kliminate.com.
 * Re-run (Actions > Reddit pool export) and re-upload the app whenever many questions change.
 *
 * Usage (repo root): DATABASE_URL=postgres://... pnpm exec tsx reddit/scripts/export-pool.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');
const db = new pg.Client({ connectionString: url, ssl: url.includes('127.0.0.1') || url.includes('localhost') ? false : { rejectUnauthorized: false } });
await db.connect();
try {
  const { rows } = await db.query(`
    select coalesce(jsonb_agg(p.e || jsonb_build_object(
             'explanation', qv.explanation,
             'sourceName', qv.source_name,
             'sourceUrl', qv.source_url,
             'referencePeriod', qv.reference_period
           ) - 'usage' order by p.e->>'versionId'), '[]'::jsonb) v
      from jsonb_array_elements(public.generator_pool_internal()) p(e)
      join public.question_versions qv on qv.id = (p.e->>'versionId')::uuid`);
  const pool = rows[0].v as unknown[];
  if (pool.length < 100) throw new Error(`only ${pool.length} questions: refusing to write a tiny pool`);
  const out = resolve(import.meta.dirname, '../src/server/data/pool.json');
  mkdirSync(resolve(out, '..'), { recursive: true });
  writeFileSync(out, JSON.stringify(pool) + '\n');
  console.log(`wrote ${pool.length} questions to ${out}`);
} finally {
  await db.end();
}
