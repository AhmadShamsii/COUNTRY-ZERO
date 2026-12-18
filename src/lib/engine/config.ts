import type { GameMode } from './types';

/** Difficulty tiers by round position (2026-12 rework): 1 easy, 2 medium, 3 hard, 4 extra hard (final). */
export type Tier = 1 | 2 | 3 | 4;

/**
 * Categories the generator may use, in every mode. Kept in one place so it is easy to edit.
 * Blocked everywhere: animal or plant ranges, UNESCO listings, "partly" history, Olympic medal tables and niche
 * statistics. Those live in other categories (wildlife, landmarks, history, sports, technology, ...), so leaving those
 * categories out of this list blocks them. Questions outside the list are rejected with `category_not_allowed`.
 */
export const ALLOWED_CATEGORIES: readonly string[] = [
  'flags',
  'capitals',
  'country_names',
  'globe_lines',
  'borders',
  'waters_mountains',
  'government_history',
  'everyday_life',
  'alliances',
  'sports_fame',
  'size_bands',
  // Existing categories kept when their questions pass the rules.
  'geography',
  'organizations',
  'economy',
  // Re-enabled with migration 104 (2026-12-18).
  'wildlife',
  'science_space',
];

export interface ModeConfig {
  minRounds: number;
  maxRounds: number;
  finalPoolMin: number;
  finalPoolMax: number;
  /**
   * Most countries a round may eliminate, by tier (index 0 = tier 1), counted against the countries still active in
   * that round. Continents 8/12/15/20; World 20/25/35/35 (Ahmad, 2026-12-03 follow-up; earlier 20/25/30/30 and 15/20/25/30 could not bring 195
   * countries down to one).
   */
  tierCaps: [number, number, number, number];
  /**
   * How rounds are split into tiers. 'midpoint': by each round's midpoint (Continents). 'proportional': 40/30/20/10% of
   * the rounds, largest remainder first, ties to the harder tier (World, Ahmad 2026-12-03: 10 = 4/3/2/1, 12 = 5/4/2/1,
   * 15 = 6/4/3/2). The final round is always tier 4.
   */
  tierSplit: TierSplit;
  /**
   * Whether the tier cap applies to a question's complete answer set (World, Ahmad 2026-12-03) or only to the answers
   * still on the map.
   */
  capOnFullSet: boolean;
  /**
   * Question difficulties each tier may use (index 0 = tier 1). A round never uses a question harder than its tier,
   * except tier 1, which may also use medium questions (Ahmad, 2026-12-02). A question at exactly the tier ranks higher.
   */
  tierDifficulties: [number[], number[], number[], number[]];
  /** Difficulties the final round may use; defaults to tier 4's. World: Expert (4) only, so the last round is never a giveaway. */
  finalDifficulties?: number[];
  /** Fewest countries a non-final round may eliminate. */
  minCount: number;
  maxPerCategory: number;
  allowMediumLeakage: boolean;
  /** Categories this mode may use (see ALLOWED_CATEGORIES). */
  allowedCategories: readonly string[];
  /**
   * Numeric-rule questions are rejected in a round when an active country's value is within this share of the cutoff
   * (0.05 = 5%; Ahmad, 2026-12-02). The countries are precomputed into EngineQuestion.borderline.
   */
  borderlineShare: number;
  pointBudget: PointBudget;
}

/**
 * Point-budget awareness. Scoring is one point per missed or wrong country, so a round's matching set is the most a
 * player can lose in it by missing every match. These limits are shares of the challenge's starting points.
 */
export interface PointBudget {
  /** Hard limit: a non-final round may not have more matching countries than this share of the starting points. */
  maxRoundShare: number;
  /** Soft limit: above this share the question is ranked lower, so smaller matching sets are preferred. */
  softRoundShare: number;
  /**
   * Whole-sequence check: the expected loss of the 'typical' simulation player over all rounds may not exceed this
   * share of the starting points (a sequence that a typical player is expected to lose is rejected).
   */
  maxTypicalLossShare: number;
}

export interface GeneratorConfig {
  modes: Record<GameMode, ModeConfig>;
  /** Countries that may never be the hidden country (by id). */
  neverHidden: string[];
  /** Search limits (prevent runaway computation). */
  maxNodesPerHidden: number;
  /** Search nodes over all hidden countries; the search stops (keeping the best sequence so far) once reached. */
  maxTotalNodes: number;
  maxSolutionsPerHidden: number;
  maxHiddenCandidates: number;
  branchFactor: number;
  generatorVersion: string;
}

const TIER_DIFFICULTIES: ModeConfig['tierDifficulties'] = [[1, 2], [2, 1], [3, 2], [4, 3]];

export const DEFAULT_CONFIG: GeneratorConfig = {
  modes: {
    world: {
      minRounds: 10,
      maxRounds: 15,
      finalPoolMin: 5,
      finalPoolMax: 8,
      tierCaps: [20, 25, 35, 35],
      tierSplit: 'proportional',
      capOnFullSet: true,
      tierDifficulties: TIER_DIFFICULTIES,
      finalDifficulties: [4],
      minCount: 3,
      maxPerCategory: 3,
      allowMediumLeakage: true,
      allowedCategories: ALLOWED_CATEGORIES,
      borderlineShare: 0.05,
      // Shares of 80 points (Ahmad 2026-12-04): the same absolute caps as before (35 and 20 matches per round).
      pointBudget: { maxRoundShare: 35 / 80, softRoundShare: 20 / 80, maxTypicalLossShare: 0.85 },
    },
    continent: {
      minRounds: 5,
      maxRounds: 7,
      finalPoolMin: 5,
      finalPoolMax: 8,
      tierCaps: [8, 12, 15, 20],
      tierSplit: 'midpoint',
      capOnFullSet: false,
      tierDifficulties: TIER_DIFFICULTIES,
      minCount: 2,
      maxPerCategory: 2,
      allowMediumLeakage: true,
      allowedCategories: ALLOWED_CATEGORIES,
      borderlineShare: 0.05,
      // Shares of 20 points (Ahmad 2026-12-04): the same absolute caps as before (20 and 15 matches per round).
      pointBudget: { maxRoundShare: 20 / 20, softRoundShare: 15 / 20, maxTypicalLossShare: 0.85 },
    },
  },
  neverHidden: ['ISR'],
  maxNodesPerHidden: 6000,
  maxTotalNodes: 150000,
  maxSolutionsPerHidden: 12,
  maxHiddenCandidates: 120,
  branchFactor: 7,
  generatorVersion: 'cz-gen-3',
};

export type TierSplit = 'midpoint' | 'proportional';

const SHARES = [4, 3, 2, 1]; // tenths of the rounds for tiers 1-4

/** Rounds per tier for a proportional split: 40/30/20/10%, largest remainder first, ties to the harder tier. */
function proportionalCounts(planned: number): number[] {
  const counts = SHARES.map((k) => Math.floor((k * planned) / 10));
  const order = [0, 1, 2, 3].sort((a, b) => (SHARES[b] * planned) % 10 - (SHARES[a] * planned) % 10 || b - a);
  for (let left = planned - counts.reduce((x, y) => x + y, 0), i = 0; left > 0; left--, i++) counts[order[i % 4]]++;
  if (counts[3] === 0 && planned > 0) {
    counts[3] = 1;
    counts[counts.indexOf(Math.max(...counts.slice(0, 3)))]--;
  }
  return counts;
}

/**
 * Tier of a round. 'midpoint' (default): from the round's midpoint (i + 0.5) / planned: first 40% tier 1, next 30%
 * tier 2, next 20% tier 3, last 10% tier 4 (6 rounds: 1, 1, 2, 2, 3, 4). 'proportional': see proportionalCounts.
 * The final round is always tier 4.
 */
export function tierFor(roundIndex: number, plannedRounds: number, split: TierSplit = 'midpoint'): Tier {
  if (roundIndex >= plannedRounds - 1) return 4;
  if (split === 'proportional') {
    const c = proportionalCounts(plannedRounds);
    let end = 0;
    for (let t = 0; t < 4; t++) {
      end += c[t];
      if (roundIndex < end) return (t + 1) as Tier;
    }
    return 4;
  }
  const m = (roundIndex + 0.5) / plannedRounds + 1e-9;
  if (m < 0.4) return 1;
  if (m < 0.7) return 2;
  if (m < 0.9) return 3;
  return 4;
}

export const tierPlan = (plannedRounds: number, split: TierSplit = 'midpoint'): Tier[] =>
  Array.from({ length: plannedRounds }, (_, i) => tierFor(i, plannedRounds, split));

/** Most countries a round may eliminate. Never more than the tier cap. */
export const tierCap = (cfg: ModeConfig, tier: Tier) => cfg.tierCaps[tier - 1];

/** Whether a question difficulty may be used in a round of this tier. */
export const difficultyAllowed = (cfg: ModeConfig, tier: Tier, difficulty: number) => cfg.tierDifficulties[tier - 1].includes(difficulty);
/** Difficulty the final round may have: finalDifficulties when set (World: Expert only), else tier 4's. */
export const finalDifficultyAllowed = (cfg: ModeConfig, difficulty: number) => (cfg.finalDifficulties ?? cfg.tierDifficulties[3]).includes(difficulty);
