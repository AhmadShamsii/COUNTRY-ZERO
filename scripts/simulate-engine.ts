/**
 * Simulates the challenge generator with the real country registry and question pool, and reports how the generated
 * sequences behave under the live scoring rules (one point per missed or wrong country, no multipliers).
 *
 * Usage: pnpm engine:simulate [--runs 60] [--library] [--json out.json]
 *   --library  also uses the dataset library questions as if they were approved (simulation only).
 */
import { writeFileSync } from 'node:fs';
import { generateChallenge } from '../src/lib/engine/generator';
import { simulateSequence, summarizeSimulations, type SequenceSimulation } from '../src/lib/engine/simulation';
import { continentStartingPoints, WORLD_STARTING_POINTS } from '../src/lib/engine/scoring';
import type { ContinentGroup, GameMode } from '../src/lib/engine/types';
import { engineQuestionsFromSeed } from './lib/load';

const argv = process.argv.slice(2);
const arg = (name: string, def: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};
const RUNS = Number(arg('--runs', '60'));
const { questions, registry } = engineQuestionsFromSeed({ includeLibrary: argv.includes('--library') });
const byVersion = new Map(questions.map((q) => [q.versionId, q]));

const setups: { mode: GameMode; continent: ContinentGroup | null }[] = [
  { mode: 'world', continent: null },
  ...(['europe', 'africa', 'asia_oceania', 'americas'] as ContinentGroup[]).map((c) => ({ mode: 'continent' as const, continent: c })),
];

const report: Record<string, unknown> = { questions: questions.length, runsPerSetup: RUNS };
for (const s of setups) {
  const label = s.continent ?? 'world';
  const points = s.mode === 'world' ? WORLD_STARTING_POINTS : continentStartingPoints(registry.filter((c) => c.playable && c.continent === s.continent).length);
  const sims: SequenceSimulation[] = [];
  const failures: Record<string, number> = {};
  const usage: Record<string, number> = {};
  for (let i = 0; i < RUNS; i++) {
    const r = generateChallenge({ registry, questions, mode: s.mode, continent: s.continent, seed: `sim-${label}-${i}`, usage });
    if (!r.ok) {
      for (const x of r.reasons) failures[x] = (failures[x] ?? 0) + 1;
      continue;
    }
    for (const round of r.snapshot.rounds) usage[byVersion.get(round.versionId)!.questionId] = (usage[byVersion.get(round.versionId)!.questionId] ?? 0) + 1;
    sims.push(simulateSequence(r.snapshot, byVersion, points));
  }
  report[label] = { startingPoints: points, ...summarizeSimulations(sims, RUNS), failures };
}
const out = arg('--json', '');
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
