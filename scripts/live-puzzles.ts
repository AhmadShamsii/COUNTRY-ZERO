/**
 * Go-live (Ahmad 2026-12-03): builds the first new-format puzzles straight in a database and schedules them ahead.
 * Reads the published library with generator_pool_internal(), generates Continents puzzles (different final questions
 * and mostly new questions per continent) and World puzzles, saves each through save_challenge_internal (the database
 * re-checks every rule), publishes it, then schedules every coming day by the weekly plan (daily_due). Days that
 * already have a puzzle are kept; a day with no puzzle left stays empty for the daily job (auto-daily) to fill.
 * Idempotent: a seed that is already saved is skipped.
 *
 * Usage: DATABASE_URL=postgres://... tsx scripts/live-puzzles.ts [--per 15] [--world 8] [--prefix live1] [--no-schedule]
 */
import pg from 'pg';
import { generateChallenge, generateChallengeVaried } from '../src/lib/engine/generator';
import type { ContinentGroup, EngineQuestion, GameMode, RegistryCountry } from '../src/lib/engine/types';
import { loadRegistry } from './lib/load';

const argv = process.argv.slice(2);
const arg = (n: string, d: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const PER = Number(arg('--per', '15'));
const WORLD = Number(arg('--world', '8'));
const PREFIX = arg('--prefix', 'live1');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');
const db = new pg.Client({ connectionString: url, ssl: url.includes('127.0.0.1') || url.includes('localhost') ? false : { rejectUnauthorized: false } });
await db.connect();
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0]?.v as T;

try {
  const pool = await one<(EngineQuestion & { usage: number })[]>('select public.generator_pool_internal() v');
  const usage: Record<string, number> = Object.fromEntries(pool.map((q) => [q.questionId, q.usage ?? 0]));
  const qidOf = new Map(pool.map((q) => [q.versionId, q.questionId]));
  const registry = loadRegistry() as RegistryCountry[];
  console.log(`${pool.length} published questions`);

  const save = async (mode: GameMode, continent: ContinentGroup | null, seed: string) => {
    if (await one<boolean>('select exists (select 1 from public.challenges where seed = $1) v', [seed])) return 'exists';
    const input = { registry, questions: pool, mode, continent, seed, usage, recentHidden };
    const r = mode === 'world' ? generateChallenge(input) : generateChallengeVaried(input);
    if (!r.ok) return 'none';
    const s = r.snapshot;
    try {
      await db.query('begin');
      const id = await one<string>('select public.save_challenge_internal($1::jsonb, null) v', [
        JSON.stringify({ mode, continent, hidden_country_id: s.hiddenCountryId, seed: s.seed, generator_version: s.generatorVersion, score: s.score,
          question_version_ids: s.rounds.map((x) => x.versionId) }),
      ]);
      await db.query("update public.challenges set status = 'published', published_at = now() where id = $1", [id]);
      await db.query('commit');
    } catch (e) {
      await db.query('rollback');
      console.log(`::warning::${seed}: the database refused it: ${(e as Error).message}`);
      return 'refused';
    }
    recentHidden.push(s.hiddenCountryId);
    for (const x of s.rounds) {
      const k = qidOf.get(x.versionId) ?? x.versionId;
      usage[k] = (usage[k] ?? 0) + 1;
    }
    return `${s.hiddenCountryId}, ${s.rounds.length} rounds`;
  };

  let recentHidden: string[] = [];
  for (const continent of ['europe', 'africa', 'asia', 'americas_oceania'] as ContinentGroup[]) {
    recentHidden = [];
    let n = 0;
    for (let i = 0; n < PER && i < PER * 3; i++) {
      const res = await save('continent', continent, `${PREFIX}-${continent}-${i}`);
      if (res !== 'none' && res !== 'refused') n++;
    }
    console.log(`::notice::${continent}: ${n} puzzles`);
  }
  recentHidden = [];
  let w = 0;
  for (let i = 0; w < WORLD && i < WORLD * 4; i++) {
    const res = await save('world', null, `${PREFIX}-world-${i}`);
    if (res !== 'none' && res !== 'refused') w++;
    console.log(`${PREFIX}-world-${i}: ${res}`);
  }
  console.log(`::notice::World: ${w} puzzles`);

  if (argv.includes('--no-schedule')) process.exit(0);
  // Schedule ahead by the weekly plan, each puzzle once, oldest seed first.
  const days = await one<{ scheduled: number; last: string | null; gaps: number }>(
    `with r as (select public.schedule_ahead_internal($1) v) select v from r`, [`${PREFIX}-%`],
  );
  console.log(`::notice::Scheduled ${days.scheduled} new day(s); scheduled through ${days.last}; ${days.gaps} day(s) in that range left for the daily job`);
} finally {
  await db.end();
}
