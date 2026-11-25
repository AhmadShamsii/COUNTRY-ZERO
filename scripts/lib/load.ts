/** Helpers shared by build scripts and tests: load registry/facts and resolve seed questions. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveAttributeRule, resolveExplicitSet } from '../../src/lib/engine/rules';
import type { EngineQuestion, FactTable, RegistryCountry } from '../../src/lib/engine/types';
import { SEED_QUESTIONS, type SeedQuestion } from '../../data/questions/seed-questions';
import { LIBRARY_QUESTIONS } from '../../data/questions/library-questions';

const ROOT = resolve(import.meta.dirname, '../..');
export const loadRegistry = (): any[] => JSON.parse(readFileSync(resolve(ROOT, 'src/data/countries.json'), 'utf8'));
export const loadFacts = (): { facts: FactTable; sources: any[]; attributes: any[]; retrievedAt: string } =>
  JSON.parse(readFileSync(resolve(ROOT, 'data/generated/facts.json'), 'utf8'));

/** Pre-v2 categories mapped onto the 16 library categories (local fixtures only). */
export const FIXTURE_CATEGORY: Record<string, string> = {
  geography: 'geography', history: 'history', politics: 'organizations', economy: 'economy', culture: 'culture_heritage',
  science_nature: 'energy', organizations: 'organizations', brands: 'technology', transportation: 'transport', climate: 'energy',
  demographics: 'unusual', other: 'landmarks',
};
/** Old 1..5 difficulty to the four levels (1, 2, 2, 3, 4), so the old first-round and final-round rules map onto the new ones. */
export const fixtureDifficulty = (d: number) => [1, 1, 2, 2, 3, 4][Math.min(5, Math.max(1, d))];

export const SOURCE_QUALITY: Record<string, number> = { wb_population: 3, wb_gdp: 3, un_m49: 3, owid_energy: 3, owid_co2: 3, derived: 3, ne_admin0: 2, mledoze: 2 };

export function seedExplicitIds(q: SeedQuestion, facts: FactTable, playable: string[]): string[] {
  const e = q.explicitFrom!;
  return playable.filter((id) => {
    const v = facts[id]?.[e.attribute]?.v;
    if (e.isTrue) return v === true;
    if (e.contains) return Array.isArray(v) && v.includes(e.contains);
    return false;
  });
}

/**
 * The seed questions as the engine sees them. With includeLibrary, the dataset library questions are added as if an
 * administrator had approved them (and the seed questions they supersede are dropped): for simulations only.
 */
export function engineQuestionsFromSeed(opts: { includeLibrary?: boolean } = {}): { questions: EngineQuestion[]; registry: RegistryCountry[] } {
  const reg = loadRegistry();
  const { facts } = loadFacts();
  const playable = reg.filter((c) => c.playable).map((c) => c.id);
  const superseded = new Set(opts.includeLibrary ? LIBRARY_QUESTIONS.flatMap((q) => q.supersedes ?? []) : []);
  const pool: SeedQuestion[] = [
    ...SEED_QUESTIONS.filter((q) => q.status === 'automatically_verified' && !superseded.has(q.key)),
    ...(opts.includeLibrary ? LIBRARY_QUESTIONS : []),
  ];
  const questions = pool.map((q, i) => {
    const res = q.rule ? resolveAttributeRule(q.rule, playable, facts) : resolveExplicitSet(seedExplicitIds(q, facts, playable));
    return {
      versionId: `v-${String(i).padStart(3, '0')}-${q.key}`,
      questionId: q.key,
      statement: q.statement.en,
      category: FIXTURE_CATEGORY[q.category] ?? 'unusual',
      group: FIXTURE_CATEGORY[q.category] ?? 'unusual',
      difficulty: fixtureDifficulty(q.difficulty),
      finalWorld: fixtureDifficulty(q.difficulty) >= 3,
      finalContinents: fixtureDifficulty(q.difficulty) >= 3 ? (['asia', 'europe', 'africa', 'americas_oceania'] as const).slice() : [],
      family: q.family,
      leakageRisk: q.leakage,
      sourceQuality: SOURCE_QUALITY[q.sourceId] ?? 1,
      matching: res.matching,
      unknown: res.unknown,
    };
  });
  return { questions, registry: reg.map((c) => ({ id: c.id, name: c.name, continent: c.continent, playable: c.playable })) };
}
