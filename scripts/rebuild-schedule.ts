/**
 * Rebuilds the booked daily puzzles so questions rest between uses (Ahmad 2026-12-18).
 *
 * For every day from --from to --to (default: the day after tomorrow to the last booked day), in date order, it builds
 * a fresh puzzle for the day's mode and continent (daily_due) from the published library, leaving out every question
 * whose topic (scripts/lib/cooldown.ts) is used on a day less than --cooldown days away (default 21). Questions with
 * fewer uses so far, such as new ones, are preferred. If no puzzle can be built, the cooldown is shortened for that day
 * only (14, then 7 days, then none); if still nothing works, the day keeps its old puzzle. Each new puzzle is saved
 * through save_challenge_internal (the database re-checks every rule), published, and put on its day with
 * set_schedule_internal; the puzzle it replaces (never played: it was in the future) is archived.
 * Days already published (today and earlier) are never touched.
 *
 * Usage: DATABASE_URL=postgres://... tsx scripts/rebuild-schedule.ts [--from 2026-12-20] [--to 2027-06-15]
 *          [--cooldown 21] [--prefix rb1218] [--marker rebuild-2026-12-18] [--dry-run]
 * --marker: skip the whole run if live_meta.applied already has this name; record it after a successful run.
 * --include-sql FILE (dry run only): run this migration inside a transaction just to read the question pool, then roll
 *   it back, so a preview sees questions that only the apply run adds.
 * --max-minutes N: stop building after N minutes (the rest keep their old puzzle, or the daily job fills them). A
 *   later run resumes: days whose puzzle already has this --prefix are kept as they are.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { generateChallenge } from '../src/lib/engine/generator';
import type { ContinentGroup, EngineQuestion, GameMode, RegistryCountry } from '../src/lib/engine/types';
import { addDays, blockedQuestions, cooldownLadder, topicClusters, type DayRounds } from './lib/cooldown';
import { loadRegistry } from './lib/load';
import { loadScheduledDays, toDayRounds } from './lib/schedule-usage';

const argv = process.argv.slice(2);
const arg = (n: string, d: string | null) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const dry = argv.includes('--dry-run');
const COOLDOWN = Number(arg('--cooldown', '21'));
const PREFIX = arg('--prefix', 'rb1218')!;
const MARKER = arg('--marker', null);
const INCLUDE_SQL = arg('--include-sql', null);
const MAX_MINUTES = Number(arg('--max-minutes', '0'));
const started = Date.now();
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');
const db = new pg.Client({ connectionString: url, ssl: url.includes('127.0.0.1') || url.includes('localhost') ? false : { rejectUnauthorized: false } });
await db.connect();
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0]?.v as T;

/** Share of question uses that repeat a topic used fewer than n days earlier, over the given days. */
function repeatShare(used: DayRounds, topicOf: Map<string, string>, from: string, to: string, n: number) {
  let uses = 0, repeats = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const recent = new Set<string>();
    for (let k = 1; k < n; k++) for (const q of used.get(addDays(d, -k)) ?? []) recent.add(topicOf.get(q) ?? q);
    for (const q of used.get(d) ?? []) { uses++; if (recent.has(topicOf.get(q) ?? q)) repeats++; }
  }
  return uses ? Math.round((repeats / uses) * 1000) / 10 : 0;
}

try {
  if (MARKER && !dry) {
    await db.query('create schema if not exists live_meta; create table if not exists live_meta.applied (name text primary key, applied_at timestamptz not null default now())');
    if (await one<boolean>('select exists (select 1 from live_meta.applied where name = $1) v', [MARKER])) {
      console.log(`::notice::Schedule rebuild ${MARKER} already done; nothing to do.`);
      process.exit(0);
    }
  }
  const today = await one<string>("select ((now() at time zone 'utc')::date)::text v");
  const from = [arg('--from', addDays(today, 2))!, addDays(today, 2)].sort().at(-1)!;
  const lastBooked = await one<string | null>('select max(schedule_date)::text v from public.schedule_slots');
  const to = arg('--to', lastBooked ?? from)!;

  let pool: (EngineQuestion & { usage: number })[];
  if (INCLUDE_SQL && dry) {
    // Preview only: add the pending migration's questions for this read, then undo it.
    await db.query('begin');
    try {
      await db.query(readFileSync(INCLUDE_SQL, 'utf8'));
      pool = await one('select public.generator_pool_internal() v');
    } finally {
      await db.query('rollback');
    }
    console.log(`Pool read with ${INCLUDE_SQL} applied in a rolled-back transaction`);
  } else pool = await one('select public.generator_pool_internal() v');
  const registry = loadRegistry() as RegistryCountry[];
  const continentOf = new Map(registry.map((c) => [c.id, c.continent]));
  const topicOf = topicClusters(pool, continentOf);
  const qidOf = new Map(pool.map((q) => [q.versionId, q.questionId]));
  const newIds = new Set(pool.filter((q) => (q.usage ?? 0) === 0).map((q) => q.questionId));
  console.log(`${pool.length} published questions in ${new Set(topicOf.values()).size} topics; ${newIds.size} never used; rebuilding ${from} to ${to}, cooldown ${COOLDOWN} days${dry ? ' (dry run)' : ''}`);

  const days = await loadScheduledDays(db, addDays(from, -90), addDays(to, 60));
  const before = toDayRounds(days);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const used: DayRounds = new Map([...before].filter(([d]) => d < from || d > to));
  const hiddenOn = new Map(days.filter((d) => d.date < from || d.date > to).map((d) => [d.date, d.hidden]));

  const stats = { rebuilt: 0, kept: 0, skipped: 0, resumed: 0, stoppedAt: null as string | null, byCooldown: {} as Record<string, number>, newQuestionsUsed: new Set<string>(), keptDays: [] as string[] };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const old = byDate.get(d);
    if (old && old.dayStatus === 'published') { stats.skipped++; used.set(d, old.questionIds); continue; }
    // Built by an earlier run of this rebuild (it stopped on time): keep it.
    if (old && old.seed?.startsWith(`${PREFIX}-`)) { stats.resumed++; used.set(d, old.questionIds); hiddenOn.set(d, old.hidden); continue; }
    if (MAX_MINUTES && Date.now() - started > MAX_MINUTES * 60_000) {
      stats.stoppedAt = d;
      console.log(`::warning::Stopped at ${d} after ${MAX_MINUTES} minutes; run again to continue from here (days from ${d} keep their old puzzle meanwhile).`);
      break;
    }
    const dayStart = Date.now();
    const due = await one<{ mode: GameMode; continent: ContinentGroup | null }>('select public.daily_due($1::date) v', [d]);
    const mode = due.mode;
    const continent = mode === 'world' ? null : due.continent;
    const recentHidden = [...Array(30).keys()].map((k) => hiddenOn.get(addDays(d, -(k + 1)))).filter((x): x is string => !!x);
    const usage: Record<string, number> = {};
    for (const qs of used.values()) for (const q of qs) usage[q] = (usage[q] ?? 0) + 1;

    let built: { id: string | null; qids: string[]; hidden: string; rounds: number } | null = null;
    let usedCooldown = -1;
    for (const cd of cooldownLadder(COOLDOWN)) {
      const blocked = blockedQuestions(d, used, cd, topicOf);
      const questions = pool.filter((q) => !blocked.has(q.questionId));
      // Few seeds per level: a failed search is slow, and the next (shorter) cooldown usually works. Plain
      // generateChallenge: the cooldown already varies the final round, and the usage counts favour new questions.
      for (let k = 0; k < (mode === 'world' ? 6 : 3) && !built; k++) {
        const seed = `${PREFIX}-${d}-c${cd}-${k}`;
        const r = generateChallenge({ registry, questions, mode, continent, seed, usage, recentHidden });
        if (!r.ok) continue;
        const s = r.snapshot;
        const qids = s.rounds.map((x) => qidOf.get(x.versionId) ?? x.versionId);
        if (dry) { built = { id: null, qids, hidden: s.hiddenCountryId, rounds: s.rounds.length }; break; }
        try {
          await db.query('begin');
          const id = await one<string>('select public.save_challenge_internal($1::jsonb, null) v', [
            JSON.stringify({ mode, continent, hidden_country_id: s.hiddenCountryId, seed: s.seed, generator_version: s.generatorVersion, score: s.score,
              question_version_ids: s.rounds.map((x) => x.versionId) }),
          ]);
          await db.query("update public.challenges set status = 'published', published_at = now() where id = $1", [id]);
          await db.query('select public.set_schedule_internal($1::date, array[$2::uuid], $3, null)', [d, id, 'Rebuilt 2026-12-18 so questions rest between uses']);
          if (old) {
            await db.query(
              "update public.challenges set status = 'archived' where id = $1 and not exists (select 1 from public.attempts a where a.challenge_id = $1) and not exists (select 1 from public.schedule_slots s where s.challenge_id = $1)",
              [old.challengeId],
            );
          }
          await db.query('commit');
          built = { id, qids, hidden: s.hiddenCountryId, rounds: s.rounds.length };
        } catch (e) {
          await db.query('rollback');
          console.log(`${d}: the database refused seed ${seed}: ${(e as Error).message}`);
        }
      }
      if (built) { usedCooldown = cd; break; }
    }
    if (!built) {
      stats.kept++;
      stats.keptDays.push(d);
      if (old) { used.set(d, old.questionIds); hiddenOn.set(d, old.hidden); }
      console.log(`::warning::${d} ${mode} ${continent ?? ''}: no new puzzle could be built; ${old ? 'kept the old one' : 'left empty for the daily job'}`);
      continue;
    }
    stats.rebuilt++;
    stats.byCooldown[usedCooldown] = (stats.byCooldown[usedCooldown] ?? 0) + 1;
    for (const q of built.qids) if (newIds.has(q)) stats.newQuestionsUsed.add(q);
    used.set(d, built.qids);
    hiddenOn.set(d, built.hidden);
    console.log(`${d} ${mode} ${continent ?? ''}: ${built.rounds} rounds, hidden ${built.hidden}, cooldown ${usedCooldown}${dry ? '' : `, puzzle ${built.id}`} (${Math.round((Date.now() - dayStart) / 1000)} s, ${Math.round((Date.now() - started) / 60000)} min so far)`);
  }

  const distinct = (m: DayRounds) => { const s = new Set<string>(); for (const [d, qs] of m) if (d >= from && d <= to) qs.forEach((q) => s.add(q)); return s.size; };
  const line = (label: string, m: DayRounds) =>
    `${label}: ${distinct(m)} different questions; repeats within 7 days ${repeatShare(m, topicOf, from, to, 7)}%, within 14 days ${repeatShare(m, topicOf, from, to, 14)}%, within 21 days ${repeatShare(m, topicOf, from, to, 21)}%`;
  console.log(`::notice::${dry ? 'Dry run: would rebuild' : 'Rebuilt'} ${stats.rebuilt} days (${from} to ${to}); full cooldown on ${stats.byCooldown[COOLDOWN] ?? 0}, shorter on ${stats.rebuilt - (stats.byCooldown[COOLDOWN] ?? 0)} ${JSON.stringify(stats.byCooldown)}; kept old ${stats.kept}${stats.kept ? ` (${stats.keptDays.join(', ')})` : ''}; published days skipped ${stats.skipped}; built by an earlier run ${stats.resumed}${stats.stoppedAt ? `; STOPPED at ${stats.stoppedAt} (time limit), run again to finish` : ''}; never-used questions now used ${stats.newQuestionsUsed.size} of ${newIds.size}`);
  console.log(`::notice::Before - ${line('old schedule', before)}`);
  console.log(`::notice::After - ${line('new schedule', used)}`);
  if (MARKER && !dry && !stats.stoppedAt) await db.query('insert into live_meta.applied (name) values ($1) on conflict do nothing', [MARKER]);
} catch (e) {
  // Show the reason in the run summary too (the GitHub log view is the only other place it appears).
  console.log(`::error::${String((e as Error).message ?? e).replace(/\s+/g, ' ').slice(0, 600)}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
