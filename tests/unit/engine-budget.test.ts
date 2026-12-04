import { describe, expect, it } from 'vitest';
import { generateChallenge, startingPointsFor, validateSnapshot } from '@/lib/engine/generator';
import { DEFAULT_CONFIG } from '@/lib/engine/config';
import { expectedRoundLoss, PLAYER_MODELS, simulateSequence, summarizeSimulations } from '@/lib/engine/simulation';
import { continentStartingPoints } from '@/lib/engine/scoring';
import type { ContinentGroup } from '@/lib/engine/types';
import { engineQuestionsFromSeed } from '../../scripts/lib/load';
import { windowPool } from './syntheticPool';

// The dataset library questions are included as if approved: these tests check the engine, not the review state.
const { questions, registry } = engineQuestionsFromSeed({ includeLibrary: true });
const byVersion = new Map(questions.map((q) => [q.versionId, q]));
const typical = PLAYER_MODELS.find((m) => m.id === 'typical')!;
// World uses the synthetic window pool (see syntheticPool.ts); one World challenge is shared by the tests below.
const worldQs = windowPool(registry);
let world: ReturnType<typeof generateChallenge> | null = null;
const worldOnce = () => (world ??= generateChallenge({ registry, questions: worldQs, mode: 'world', seed: 'w0' }));

describe('ENG-BUD point-budget awareness', () => {
  it('ENG-BUD-01 starting points are fixed per mode: World 80, every Continents region 20 (Ahmad 2026-12-04)', () => {
    expect(startingPointsFor('continent')).toBe(20);
    expect(startingPointsFor('continent')).toBe(continentStartingPoints());
    expect(startingPointsFor('world')).toBe(80);
    // World rounds can cost at most 35 points (its tier-3 and tier-4 cap); Continents at most 20 of 20.
    expect(Math.round(80 * DEFAULT_CONFIG.modes.world.pointBudget.maxRoundShare)).toBe(35);
    expect(Math.round(20 * DEFAULT_CONFIG.modes.continent.pointBudget.maxRoundShare)).toBe(20);
  });

  it('ENG-BUD-02 expected loss follows the scoring rule (one point per miss or wrong pick, no multipliers)', () => {
    expect(expectedRoundLoss(20, 100, { id: 'x', recall: 1, falsePositive: 0 })).toBe(0);
    expect(expectedRoundLoss(20, 100, { id: 'x', recall: 0, falsePositive: 0 })).toBe(20);
    expect(expectedRoundLoss(20, 100, { id: 'x', recall: 0.5, falsePositive: 0.1 })).toBeCloseTo(18);
  });

  it('ENG-BUD-03 no generated non-final round can cost more than the round budget, in every mode', () => {
    const setups: [('world' | 'continent'), ContinentGroup | null][] = [['world', null], ['continent', 'europe'], ['continent', 'africa'], ['continent', 'asia'], ['continent', 'americas_oceania']];
    for (const [mode, continent] of setups) {
      const points = startingPointsFor(mode);
      for (let i = 0; i < (mode === 'world' ? 1 : 3); i++) {
        const r = mode === 'world' ? worldOnce() : generateChallenge({ registry, questions, mode, continent, seed: `bud-${mode}-${continent}-${i}` });
        const qs = mode === 'world' ? worldQs : questions;
        const versions = mode === 'world' ? new Map(worldQs.map((q) => [q.versionId, q])) : byVersion;
        if (!r.ok) throw new Error(`${mode}/${continent}: ${r.reasons.join(',')}`);
        r.snapshot.rounds.slice(0, -1).forEach((round) => expect(round.eliminated.length).toBeLessThanOrEqual(Math.floor(points * DEFAULT_CONFIG.modes[mode].pointBudget.maxRoundShare)));
        expect(validateSnapshot(r.snapshot, qs, registry, DEFAULT_CONFIG, points)).toEqual([]);
        const sim = simulateSequence(r.snapshot, versions, points);
        expect(sim.expectedGameOverRound.typical).toBeNull();
      }
    }
  }, 120_000);

  it('ENG-BUD-04 the whole sequence is validated: a valid-looking sequence over budget is rejected', () => {
    const r = worldOnce();
    if (!r.ok) throw new Error(r.reasons.join(','));
    expect(validateSnapshot(r.snapshot, worldQs, registry)).toEqual([]); // structurally valid
    const errs = validateSnapshot(r.snapshot, worldQs, registry, DEFAULT_CONFIG, 10); // a 10-point budget cannot carry it
    expect(errs).toContain('sequence_point_budget_exceeded');
    expect(errs.some((e) => /^round_\d+_penalty_too_high$/.test(e))).toBe(true);
  }, 30_000);

  it('ENG-BUD-06 easy start: the opening rounds are tier 1 and stay within its cap (World 20, Continents 8)', () => {
    const w = worldOnce();
    if (!w.ok) throw new Error(w.reasons.join(','));
    expect(w.snapshot.rounds[0].eliminated.length).toBeLessThanOrEqual(20);
    expect(w.snapshot.rounds[1].eliminated.length).toBeLessThanOrEqual(20);
    const c = generateChallenge({ registry, questions, mode: 'continent', continent: 'africa', seed: 'easy-start' });
    if (!c.ok) throw new Error(c.reasons.join(','));
    expect(c.snapshot.rounds[0].eliminated.length).toBeLessThanOrEqual(8);
    expect(c.snapshot.rounds[1].eliminated.length).toBeLessThanOrEqual(8);
  }, 60_000);

  it('ENG-BUD-05 the explorer explains the budget for every round', () => {
    const r = generateChallenge({ registry, questions, mode: 'continent', continent: 'americas_oceania', seed: 'bud-trace', trace: true });
    if (!r.ok || !r.trace) throw new Error('generation failed');
    expect(r.trace.startingPoints).toBe(continentStartingPoints());
    r.trace.rounds.filter((t) => !t.isFinal).forEach((t) => expect(t.why.join(' ')).toMatch(/Point budget: missing every match would cost \d+ of \d+/));
    for (const t of r.trace.rounds) for (const c of t.rejected.filter((x) => x.reason === 'round_penalty_too_high')) expect(c.eliminated).toBeGreaterThan(Math.floor(r.trace.startingPoints!));
    expect(r.trace.typicalExpectedLoss).toBeLessThanOrEqual(r.trace.startingPoints! * DEFAULT_CONFIG.modes.continent.pointBudget.maxTypicalLossShare);
  });
});

describe('ENG-SIM simulations with the real registry and question pool', () => {
  it('ENG-SIM-01 Continents: variety, difficulty progression and points hold across many seeds', () => {
    const sims = [];
    const usage: Record<string, number> = {};
    const regions: ContinentGroup[] = ['europe', 'africa', 'asia', 'americas_oceania'];
    for (let i = 0; i < 12; i++) {
      const r = generateChallenge({ registry, questions, mode: 'continent', continent: regions[i % 4], seed: `sim-test-${i}`, usage });
      if (!r.ok) continue;
      for (const round of r.snapshot.rounds) usage[byVersion.get(round.versionId)!.questionId] = (usage[byVersion.get(round.versionId)!.questionId] ?? 0) + 1;
      sims.push(simulateSequence(r.snapshot, byVersion, startingPointsFor('continent')));
    }
    const sum = summarizeSimulations(sims, 12);
    expect(sum.successRate).toBeGreaterThanOrEqual(0.9);
    expect(sum.maxRoundShareOfPoints.max).toBeLessThanOrEqual(DEFAULT_CONFIG.modes.continent.pointBudget.maxRoundShare);
    expect(sum.categoryRepeats.max).toBeLessThanOrEqual(1);
    expect(sum.players.typical.gameOverRate).toBe(0);
    const curve = sum.difficultyByRound.filter((d): d is number => d !== null);
    expect(curve[curve.length - 1]).toBeGreaterThan(curve[0]);
    expect(typical.recall).toBeLessThan(1);
  }, 120_000);
});
