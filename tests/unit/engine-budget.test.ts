import { describe, expect, it } from 'vitest';
import { generateChallenge, startingPointsFor, validateSnapshot } from '@/lib/engine/generator';
import { DEFAULT_CONFIG } from '@/lib/engine/config';
import { expectedRoundLoss, PLAYER_MODELS, simulateSequence, summarizeSimulations } from '@/lib/engine/simulation';
import { continentStartingPoints } from '@/lib/engine/scoring';
import type { ContinentGroup } from '@/lib/engine/types';
import { engineQuestionsFromSeed } from '../../scripts/lib/load';

// The dataset library questions are included as if approved: these tests check the engine, not the review state.
const { questions, registry } = engineQuestionsFromSeed({ includeLibrary: true });
const byVersion = new Map(questions.map((q) => [q.versionId, q]));
const typical = PLAYER_MODELS.find((m) => m.id === 'typical')!;

describe('ENG-BUD point-budget awareness', () => {
  it('ENG-BUD-01 starting points are fixed per mode: World 100, every Continents region 25', () => {
    expect(startingPointsFor('continent')).toBe(25);
    expect(startingPointsFor('continent')).toBe(continentStartingPoints());
    expect(startingPointsFor('world')).toBe(100);
    // World keeps its 75-match round cap with the higher starting points.
    expect(Math.floor(100 * DEFAULT_CONFIG.modes.world.pointBudget.maxRoundShare)).toBe(75);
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
      for (let i = 0; i < 3; i++) {
        const r = generateChallenge({ registry, questions, mode, continent, seed: `bud-${mode}-${continent}-${i}` });
        if (!r.ok) throw new Error(`${mode}/${continent}: ${r.reasons.join(',')}`);
        r.snapshot.rounds.slice(0, -1).forEach((round) => expect(round.eliminated.length).toBeLessThanOrEqual(Math.floor(points * DEFAULT_CONFIG.modes[mode].pointBudget.maxRoundShare)));
        expect(validateSnapshot(r.snapshot, questions, registry, DEFAULT_CONFIG, points)).toEqual([]);
        const sim = simulateSequence(r.snapshot, byVersion, points);
        expect(sim.expectedGameOverRound.typical).toBeNull();
      }
    }
  }, 120_000);

  it('ENG-BUD-04 the whole sequence is validated: a valid-looking sequence over budget is rejected', () => {
    const r = generateChallenge({ registry, questions, mode: 'world', seed: 'bud-seq' });
    if (!r.ok) throw new Error(r.reasons.join(','));
    expect(validateSnapshot(r.snapshot, questions, registry)).toEqual([]); // structurally valid
    const errs = validateSnapshot(r.snapshot, questions, registry, DEFAULT_CONFIG, 10); // a 10-point budget cannot carry it
    expect(errs).toContain('sequence_point_budget_exceeded');
    expect(errs.some((e) => /^round_\d+_penalty_too_high$/.test(e))).toBe(true);
  }, 30_000);

  it('ENG-BUD-06 easy start: the opening rounds stay small (World 12 then 25, Continents 8 then 12)', () => {
    const w = generateChallenge({ registry, questions, mode: 'world', seed: 'easy-start' });
    if (!w.ok) throw new Error(w.reasons.join(','));
    expect(w.report.earlyCapsRelaxed).toBeFalsy();
    expect(w.snapshot.rounds[0].eliminated.length).toBeLessThanOrEqual(12);
    expect(w.snapshot.rounds[1].eliminated.length).toBeLessThanOrEqual(25);
    const c = generateChallenge({ registry, questions, mode: 'continent', continent: 'africa', seed: 'easy-start' });
    if (!c.ok) throw new Error(c.reasons.join(','));
    expect(c.snapshot.rounds[0].eliminated.length).toBeLessThanOrEqual(8);
    expect(c.snapshot.rounds[1].eliminated.length).toBeLessThanOrEqual(12);
  }, 30_000);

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
  it('ENG-SIM-01 World: variety, difficulty progression and points hold across many seeds', () => {
    const sims = [];
    const usage: Record<string, number> = {};
    for (let i = 0; i < 12; i++) {
      const r = generateChallenge({ registry, questions, mode: 'world', seed: `sim-test-${i}`, usage });
      if (!r.ok) continue;
      for (const round of r.snapshot.rounds) usage[byVersion.get(round.versionId)!.questionId] = (usage[byVersion.get(round.versionId)!.questionId] ?? 0) + 1;
      sims.push(simulateSequence(r.snapshot, byVersion, startingPointsFor('world')));
    }
    const sum = summarizeSimulations(sims, 12);
    expect(sum.successRate).toBeGreaterThanOrEqual(0.9);
    expect(sum.maxRoundShareOfPoints.max).toBeLessThanOrEqual(DEFAULT_CONFIG.modes.world.pointBudget.maxRoundShare);
    expect(sum.categoryRepeats.max).toBeLessThanOrEqual(1);
    expect(sum.distinctCategories!).toBeGreaterThanOrEqual(5);
    expect(sum.players.typical.gameOverRate).toBe(0);
    expect(sum.players.expert.meanPointsLeft!).toBeGreaterThan(30);
    const curve = sum.difficultyByRound.filter((d): d is number => d !== null);
    expect(curve[curve.length - 1]).toBeGreaterThan(curve[0]);
    expect(typical.recall).toBeLessThan(1);
  }, 120_000);
});
