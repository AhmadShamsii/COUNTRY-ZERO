/**
 * Generates the next day's puzzle a day ahead when nothing is scheduled (2026-12, Ahmad).
 * For each UTC date from tomorrow to the day after with no puzzle, it generates a fresh puzzle for the due mode and
 * continent (new hidden country first, least-used questions first), saves it through save_challenge_internal (the
 * database re-checks every rule) and schedules it as a draft with auto_schedule_internal. If the generator finds no
 * valid puzzle the day is left empty and ensure_daily's fallback pick still covers it.
 *
 * Usage: DATABASE_URL=postgres://... tsx scripts/auto-daily.ts [--dry-run]
 */
import pg from 'pg';
import { generateChallenge, generateChallengeVaried } from '../src/lib/engine/generator';
import type { ContinentGroup, EngineQuestion, GameMode, RegistryCountry } from '../src/lib/engine/types';
import { addDays, blockedQuestions, cooldownLadder, topicClusters } from './lib/cooldown';
import { loadRegistry } from './lib/load';
import { loadScheduledDays, toDayRounds } from './lib/schedule-usage';

/** Days a question rests after a use before it may come back (Ahmad 2026-12-18); shortened only if no puzzle fits. */
const COOLDOWN = 21;

const dry = process.argv.includes('--dry-run');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');
const db = new pg.Client({ connectionString: url, ssl: url.includes('127.0.0.1') || url.includes('localhost') ? false : { rejectUnauthorized: false } });
await db.connect();
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0]?.v as T;

try {
  const needed = await one<{ date: string; due: { mode: GameMode; continent: ContinentGroup | null } }[]>('select public.auto_daily_needed() v');
  if (!needed.length) console.log('Tomorrow and the day after already have a puzzle.');
  else {
    const pool = await one<(EngineQuestion & { usage: number })[]>('select public.generator_pool_internal() v');
    const recentHidden = await one<string[]>('select public.auto_daily_recent_hidden() v');
    const usage = Object.fromEntries(pool.map((q) => [q.questionId, q.usage ?? 0])); // by question id, as the generator reads it
    const qidOf = new Map(pool.map((q) => [q.versionId, q.questionId]));
    const registry = loadRegistry() as RegistryCountry[];
    const topicOf = topicClusters(pool, new Map(registry.map((c) => [c.id, c.continent])));
    const used = toDayRounds(await loadScheduledDays(db, addDays(needed[0].date, -COOLDOWN), addDays(needed.at(-1)!.date, COOLDOWN)));
    for (const { date, due } of needed) {
      const mode = due.mode;
      const continent = mode === 'world' ? null : due.continent;
      let saved: string | null = null;
      for (const cd of cooldownLadder(COOLDOWN)) {
      if (saved) break;
      const blocked = blockedQuestions(date, used, cd, topicOf);
      const questions = pool.filter((q) => !blocked.has(q.questionId));
      for (let k = 0; k < (mode === 'world' ? 12 : 5) && !saved; k++) { // World builds ~40% of seeds since the final-cluster rule (2026-12-05)
        const seed = cd === COOLDOWN ? `auto-${date}-${k}` : `auto-${date}-c${cd}-${k}`;
        const r = (mode === 'world' ? generateChallenge : generateChallengeVaried)({ registry, questions, mode, continent, seed, usage, recentHidden });
        if (!r.ok) {
          console.log(`${date} ${mode} ${continent ?? ''}: seed ${seed} found no valid puzzle (${r.reasons.join(', ')})`);
          continue;
        }
        const s = r.snapshot;
        if (dry) {
          console.log(`${date}: would save ${mode} ${continent ?? ''} hidden ${s.hiddenCountryId}, ${s.rounds.length} rounds`);
          saved = 'dry-run';
          break;
        }
        try {
          await db.query('begin');
          const id = await one<string>('select public.save_challenge_internal($1::jsonb, null) v', [
            JSON.stringify({ mode, continent, hidden_country_id: s.hiddenCountryId, seed: s.seed, generator_version: s.generatorVersion, score: s.score,
              question_version_ids: s.rounds.map((x) => x.versionId) }),
          ]);
          const ok = await one<boolean>('select public.auto_schedule_internal($1::date, $2::uuid) v', [date, id]);
          await db.query(ok ? 'commit' : 'rollback');
          if (ok) {
            saved = id;
            recentHidden.unshift(s.hiddenCountryId);
            for (const x of s.rounds) { const k = qidOf.get(x.versionId) ?? x.versionId; usage[k] = (usage[k] ?? 0) + 1; };
            used.set(date, s.rounds.map((x) => qidOf.get(x.versionId) ?? x.versionId));
            console.log(`${date}: generated ${mode} ${continent ?? ''} puzzle ${id} (hidden ${s.hiddenCountryId}, ${s.rounds.length} rounds, questions rest ${cd} days)`);
          } else {
            console.log(`${date}: a puzzle was scheduled meanwhile; nothing saved.`);
            saved = 'taken';
          }
        } catch (e) {
          await db.query('rollback');
          console.log(`${date}: the database refused seed ${seed}: ${(e as Error).message}`);
        }
      }
      }
      if (!saved) console.log(`::warning::${date}: no ${mode} puzzle could be generated; the day's fallback pick will be used.`);
    }
  }
} finally {
  await db.end();
}
