/**
 * Question gap report: for World and each Continents region, how many published questions the generator can use per
 * tier and category, how many fit each tier's cap, how many can be a final round, and how many more are needed for the
 * puzzle targets (30 per region, 10 World). It also generates the target number of puzzles in a row (with usage and
 * recent hidden countries, like the admin does) and reports how many succeed and why the others fail.
 *
 * Usage: pnpm questions:gaps --pool pool.json [--reuse 3] [--no-generate] [--json out.json]
 *   pool.json  the output of `select public.admin_generator_pool()` (an array of questions), e.g. from the admin
 *              Generator page's "Download pool" button.
 *   --reuse    how many of the target puzzles one question may appear in (default 3).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_CONFIG, difficultyAllowed, tierCap, tierPlan, type ModeConfig, type Tier } from '../src/lib/engine/config';
import { generateChallenge, inFinalPool, initialPool } from '../src/lib/engine/generator';
import type { ContinentGroup, EngineQuestion, GameMode, RegistryCountry } from '../src/lib/engine/types';
import { loadRegistry } from './lib/load';

const argv = process.argv.slice(2);
const arg = (name: string, def: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};
const poolPath = arg('--pool', '');
if (!poolPath) {
  console.error('Usage: pnpm questions:gaps --pool pool.json [--reuse 3] [--no-generate] [--json out.json]');
  process.exit(1);
}
const REUSE = Number(arg('--reuse', '3'));
const questions: EngineQuestion[] = JSON.parse(readFileSync(resolve(poolPath), 'utf8'));
const registry = loadRegistry() as RegistryCountry[];
const questionOf = new Map(questions.map((q) => [q.versionId, q.questionId]));
const TIERS: Tier[] = [1, 2, 3, 4];

const setups: { label: string; mode: GameMode; continent: ContinentGroup | null; target: number }[] = [
  { label: 'World', mode: 'world', continent: null, target: 10 },
  { label: 'Europe', mode: 'continent', continent: 'europe', target: 30 },
  { label: 'Africa', mode: 'continent', continent: 'africa', target: 30 },
  { label: 'Asia', mode: 'continent', continent: 'asia', target: 30 },
  { label: 'Americas & Oceania', mode: 'continent', continent: 'americas_oceania', target: 30 },
];

/** Rounds per tier in a typical puzzle (the planned length the generator lands on most: World 12, Continents 6). */
function roundsPerTier(cfg: ModeConfig, mode: GameMode): Record<Tier, number> {
  const planned = mode === 'world' ? cfg.maxRounds : Math.round((cfg.minRounds + cfg.maxRounds) / 2);
  const out = { 1: 0, 2: 0, 3: 0, 4: 0 } as Record<Tier, number>;
  for (const t of tierPlan(planned)) out[t]++;
  return out;
}

const report: Record<string, unknown> = { questions: questions.length, reuse: REUSE };
for (const s of setups) {
  const cfg = DEFAULT_CONFIG.modes[s.mode];
  const pool = new Set(initialPool(registry, s.mode, s.continent).map((c) => c.id));
  const inScope = questions
    .map((q) => ({ q, k: q.matching.filter((id) => pool.has(id)).length }))
    .filter(({ q, k }) => cfg.allowedCategories.includes(q.category) && k >= cfg.minCount && k < pool.size);

  const tiers = TIERS.map((t) => {
    const allowed = inScope.filter(({ q }) => difficultyAllowed(cfg, t, q.difficulty));
    const fits = allowed.filter(({ k }) => k <= tierCap(cfg, t));
    const byCategory: Record<string, number> = {};
    for (const { q } of fits) byCategory[q.category] = (byCategory[q.category] ?? 0) + 1;
    return { tier: t, cap: tierCap(cfg, t), allowed: allowed.length, fitsCap: fits.length, byCategory };
  });
  const finals = inScope.filter(
    ({ q, k }) => difficultyAllowed(cfg, 4, q.difficulty) && inFinalPool(q, s.mode, s.continent) && k >= cfg.finalPoolMin - 1 && k <= tierCap(cfg, 4),
  ).length;
  const per = roundsPerTier(cfg, s.mode);
  const needed = TIERS.map((t) => {
    const want = Math.ceil((per[t] * s.target) / REUSE);
    const have = t === 4 ? finals : tiers[t - 1].fitsCap;
    return { tier: t, want, have, more: Math.max(0, want - have) };
  });

  let generated: Record<string, unknown> | null = null;
  if (!argv.includes('--no-generate')) {
    const usage: Record<string, number> = {};
    const recentHidden: string[] = [];
    const failures: Record<string, number> = {};
    let ok = 0;
    const t0 = Date.now();
    for (let i = 0; i < s.target; i++) {
      const r = generateChallenge({ registry, questions, mode: s.mode, continent: s.continent, seed: `gaps-${s.label}-${i}`, usage, recentHidden });
      if (!r.ok) {
        for (const x of r.reasons) failures[x] = (failures[x] ?? 0) + 1;
        continue;
      }
      ok++;
      recentHidden.push(r.snapshot.hiddenCountryId);
      for (const round of r.snapshot.rounds) {
        const id = questionOf.get(round.versionId) ?? round.versionId;
        usage[id] = (usage[id] ?? 0) + 1;
      }
    }
    generated = { tried: s.target, ok, distinctHidden: new Set(recentHidden).size, failures, seconds: Math.round((Date.now() - t0) / 1000) };
  }

  report[s.label] = { countries: pool.size, usable: inScope.length, tiers, finals, needed, generated };

  console.log(`\n== ${s.label} (${pool.size} countries, ${inScope.length} usable questions)`);
  for (const t of tiers) {
    const cats = Object.entries(t.byCategory)
      .sort((a, b) => b[1] - a[1])
      .map(([c, n]) => `${c} ${n}`)
      .join(', ');
    console.log(`  Tier ${t.tier} (cap ${t.cap}): ${t.allowed} allowed, ${t.fitsCap} fit the cap  [${cats}]`);
  }
  console.log(`  Final-round candidates: ${finals}`);
  console.log(
    `  For ${s.target} puzzles (each question in at most ${REUSE}): ` +
      needed.map((n) => `tier ${n.tier} needs ${n.want}, has ${n.have}${n.more ? `, ${n.more} more` : ''}`).join('; '),
  );
  if (generated) {
    const g = generated as { ok: number; tried: number; distinctHidden: number; failures: Record<string, number>; seconds: number };
    const why = Object.entries(g.failures)
      .map(([r, n]) => `${r} ×${n}`)
      .join(', ');
    console.log(`  Generated ${g.ok} of ${g.tried} in a row (${g.distinctHidden} different hidden countries, ${g.seconds}s)${why ? `. Failures: ${why}` : ''}`);
  }
}

const out = arg('--json', '');
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
