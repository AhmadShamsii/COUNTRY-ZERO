import { BitSet } from './bitset';
import { DEFAULT_CONFIG, difficultyAllowed, finalDifficultyAllowed, tierCap, tierFor, type GeneratorConfig, type ModeConfig, type Tier, type TierSplit } from './config';
import { createRng, shuffle } from './prng';
import { AREA_ZONE, COUNTRY_AREA, worldFinalScattered } from './areas';
import { continentStartingPoints, WORLD_STARTING_POINTS } from './scoring';
import { expectedRoundLoss, PLAYER_MODELS } from './simulation';
import type {
  ChallengeRound,
  ChallengeSnapshot,
  ContinentGroup,
  CountryId,
  EngineQuestion,
  GameMode,
  RegistryCountry,
} from './types';

export interface GenerateInput {
  registry: readonly RegistryCountry[];
  questions: readonly EngineQuestion[];
  mode: GameMode;
  continent?: ContinentGroup | null;
  seed: string;
  hiddenCountryId?: CountryId | null;
  /** How often each question id has been used in existing challenges (novelty). */
  usage?: Record<string, number>;
  config?: GeneratorConfig;
  /** Optional tuning (admin explorer / preview). Leaving it out keeps the default behaviour. */
  preferences?: GeneratorPreferences;
  /** Also return an explanation of every round (eligible and rejected questions, with reasons). Read-only. */
  trace?: boolean;
  /**
   * Starting points of the challenge, for point-budget checks. Defaults to the value computed from the registry the same
   * way the server does (World: 100; every Continents region: 25).
   */
  startingPoints?: number;
  /**
   * Hidden countries of recent challenges in this mode/pool. They are tried last, so a new challenge gets a new hidden
   * country whenever the pool allows it.
   */
  recentHidden?: CountryId[];
  /** Final questions already used more than this many times (usage) are not tried. Callers relax it when nothing is found. */
  maxFinalUses?: number;
  /** Collect search diagnostics (rejections by reason, tier and category; dead ends by tier) into report.diagnostics. */
  diagnostics?: boolean;
}

/** Search diagnostics (input.diagnostics): why candidate questions were turned down while building rounds. */
export interface SearchDiagnostics {
  /** Rejections of candidate questions in non-final rounds, by reason. */
  rejects: Record<string, number>;
  /** The same, split by the tier of the round being built. */
  rejectsByTier: Record<string, Record<string, number>>;
  /** Rejections by question category (every reason). */
  rejectsByCategory: Record<string, number>;
  /** Questions that had enough answers in the pool but too few still on the map (answers already eliminated earlier). */
  overlap: number;
  /** Questions with too few answers in the pool at all (insufficient matching countries). */
  insufficient: number;
  /** Search nodes where no question fitted, by the tier of that round. */
  deadEndsByTier: Record<string, number>;
  /** Search nodes where no final question left exactly the hidden country. */
  finalDeadEnds: number;
}

/** Score lost per earlier use of the final question (Ahmad 2026-12-03: puzzles of a continent kept ending the same way). */
const FINAL_REUSE_PENALTY = 5;

/** World search: final questions tried per puzzle length, and local-search steps per final question. */
const WORLD_FINALS_PER_LENGTH = 12;
const WORLD_COVER_ITERATIONS = 15000;
/** Search budget one World final question uses (in the units of maxNodesPerHidden). */
const WORLD_COVER_COST = 250;

const TYPICAL = PLAYER_MODELS.find((m) => m.id === 'typical')!;

/** Starting points for a mode, like public.mode_budget / public.continent_starting_points (fixed per mode). */
export function startingPointsFor(mode: GameMode): number {
  return mode === 'world' ? WORLD_STARTING_POINTS : continentStartingPoints();
}

export interface GeneratorPreferences {
  /** Only questions with difficulty in [min, max] are used. */
  difficultyMin?: number;
  difficultyMax?: number;
  /** Elimination % bounds for non-final rounds (replace the stage thresholds when set). */
  minPct?: number;
  maxPct?: number;
  /** Exact number of rounds (clamped to the mode's allowed range). */
  rounds?: number;
  /** Weight per category group, 0..2 (1 = neutral, 0 = never use that group). */
  groupWeights?: Record<string, number>;
  /** 0..2 multiplier for category/group repetition penalties (1 = default). */
  variety?: number;
  /** 0..2 multiplier for the "used before" penalty (1 = default). */
  novelty?: number;
}

/** Why a question cannot be used at a point in the sequence. */
export type RejectReason =
  | 'leakage_high'
  | 'leakage_medium_not_allowed'
  | 'round_penalty_too_high'
  | 'difficulty_invalid'
  | 'outside_difficulty_range'
  | 'group_excluded'
  | 'no_match_in_pool'
  | 'eliminates_hidden'
  | 'hidden_data_missing'
  | 'family_already_used'
  | 'category_limit_reached'
  | 'category_not_allowed'
  | 'world_only_question'
  | 'tier_too_hard'
  | 'tier_too_easy'
  | 'tier_cap_exceeded'
  | 'borderline_value'
  | 'difficulty_drops_too_much'
  | 'missing_data_for_active_country'
  | 'eliminates_no_active_country'
  | 'eliminates_too_few_pct'
  | 'eliminates_too_many_pct'
  | 'eliminates_too_few_countries'
  | 'leaves_too_few_for_final'
  | 'leaves_too_many_for_remaining_rounds'
  | 'final_difficulty_too_low'
  | 'not_in_final_pool'
  | 'does_not_leave_only_hidden'
  | 'final_hidden_stands_out'
  | 'final_pool_scattered';

export const REJECT_REASON_TEXT: Record<RejectReason, string> = {
  leakage_high: 'High leakage risk: never used.',
  leakage_medium_not_allowed: 'Medium leakage risk is not allowed in this mode.',
  difficulty_invalid: 'Difficulty is not a whole number from 1 (easy) to 4 (expert).',
  round_penalty_too_high: 'Too many matching countries for this round: missing them all would cost more points than the round budget allows.',
  outside_difficulty_range: 'Outside the chosen difficulty range.',
  group_excluded: 'Its category group is switched off for this simulation.',
  no_match_in_pool: 'No country in this mode’s pool matches it.',
  eliminates_hidden: 'It would eliminate the hidden country.',
  hidden_data_missing: 'The hidden country has no data for it.',
  family_already_used: 'A question from the same family is already in the sequence.',
  category_limit_reached: 'The category already reached its per-challenge limit.',
  category_not_allowed: 'Its category is not on the allowed list (no animal or plant ranges, UNESCO listings, “partly” history, Olympic medal tables or niche statistics).',
  world_only_question: 'Only used in World puzzles.',
  tier_too_hard: 'Harder than this round’s tier allows.',
  tier_too_easy: 'More than one level easier than this round’s tier.',
  tier_cap_exceeded: 'Eliminates more countries than this round’s tier allows (counted against the countries still in play).',
  borderline_value: 'A country still in play has a value within 5% of the cutoff (too close to call).',
  difficulty_drops_too_much: 'Difficulty would drop more than one level.',
  missing_data_for_active_country: 'An active country has no data for it (never treated as “no”).',
  eliminates_no_active_country: 'Eliminates none of the countries still in play.',
  eliminates_too_few_pct: 'Eliminates too small a share of the active countries for this stage.',
  eliminates_too_many_pct: 'Eliminates too large a share of the active countries for this stage.',
  eliminates_too_few_countries: 'Eliminates fewer countries than this stage requires.',
  leaves_too_few_for_final: 'Would leave too few countries for a fair final round.',
  leaves_too_many_for_remaining_rounds: 'Would leave too many countries for the rounds left.',
  final_difficulty_too_low: 'Too easy for the final round.',
  not_in_final_pool: 'Not a curated final-round candidate for this mode.',
  does_not_leave_only_hidden: 'As a final question it would not leave exactly the hidden country.',
  final_hidden_stands_out: 'The hidden country would be the only one from its area in the final round (its continent in World), so it would be obvious.',
  final_pool_scattered: 'World final round: the countries left must all be from one part of the world, each beside another from its own area, so the hidden country is not the odd one out.',
};

export interface TraceCandidate {
  versionId: string;
  statement: string;
  category: string;
  group: string;
  difficulty: number;
  eliminated: number;
  pct: number;
  reason: RejectReason | null;
  /** Ranking score at this round (eligible questions only; higher is better). */
  rank?: number;
}

export interface TraceRound {
  roundNo: number;
  isFinal: boolean;
  activeBefore: number;
  eliminated: number;
  remaining: number;
  pct: number;
  /** Difficulty tier of the round (1 easy .. 4 extra hard) and its elimination cap. */
  tier: Tier;
  cap: number;
  idealPct: number;
  chosen: TraceCandidate;
  why: string[];
  eligible: TraceCandidate[];
  rejected: TraceCandidate[];
}

export interface GenerateTrace {
  poolSize: number;
  plannedRounds: number;
  /** Questions removed before the search (same for every hidden country, except hidden-specific reasons). */
  excluded: TraceCandidate[];
  finalCandidates: number;
  rounds: TraceRound[];
  categoryDistribution: Record<string, number>;
  groupDistribution: Record<string, number>;
  difficulty: number[];
  /** Starting points used for the point-budget checks, and the typical simulated player's expected loss over the sequence. */
  startingPoints?: number;
  typicalExpectedLoss?: number;
}

export interface GenerateReport {
  hiddenTried: number;
  nodesExplored: number;
  solutionsFound: number;
  failures: { hidden: CountryId; reason: string }[];
  /** Complete sequences rejected by the whole-sequence point-budget check. */
  sequencesRejected?: number;
  /**
   * When generation fails: the tier and pool that ran out of questions (the round where the search most often found no
   * usable question), with how many questions that tier could use in the pool at all.
   */
  exhausted?: { tier: Tier; pool: string; round: number; plannedRounds: number; usable: number };
  diagnostics?: SearchDiagnostics;
}

export type GenerateResult =
  | { ok: true; snapshot: ChallengeSnapshot; report: GenerateReport; trace?: GenerateTrace }
  | { ok: false; reasons: string[]; report: GenerateReport; trace?: GenerateTrace };

interface PreparedQuestion {
  q: EngineQuestion;
  match: BitSet;
  unknown: BitSet;
  /** Countries whose value is too close to a numeric cutoff (borderline rule). */
  borderline: BitSet;
}

interface Step {
  pq: PreparedQuestion;
  activeBefore: BitSet;
  eliminated: BitSet;
}

export function initialPool(registry: readonly RegistryCountry[], mode: GameMode, continent?: ContinentGroup | null): RegistryCountry[] {
  return registry
    .filter((c) => c.playable && (mode === 'world' || c.continent === continent))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Ideal elimination % so that the pool shrinks geometrically towards ~6.5 before the final round. */
function idealPct(n0: number, planned: number) {
  const ratio = Math.pow(6.5 / n0, 1 / Math.max(1, planned - 1));
  return (1 - ratio) * 100;
}

/**
 * Difficulty rules for a whole sequence: every round uses a difficulty its tier allows (never harder than the tier,
 * at most one level easier; tier 1 may also use medium), the final round is hard or extra hard, and difficulty never
 * drops by more than one level from one round to the next.
 */
export function difficultyProgressionOk(diffs: number[], cfg: ModeConfig): boolean {
  if (!diffs.length) return false;
  for (let i = 0; i < diffs.length; i++) if (!difficultyAllowed(cfg, tierFor(i, diffs.length, cfg.tierSplit), diffs[i])) return false;
  for (let i = 1; i < diffs.length; i++) if (diffs[i] < diffs[i - 1] - 1) return false;
  return true;
}

export function scoreSequence(
  steps: { difficulty: number; category: string; group?: string; pct: number; usage: number; sourceQuality: number; leakage: string }[],
  n0: number,
  finalPool: number,
  variety = 1,
  split: TierSplit = 'midpoint',
): number {
  const planned = steps.length;
  const ideal = idealPct(n0, planned);
  const g = (st: (typeof steps)[number]) => st.group ?? st.category;
  let s = 0;
  const nonFinal = steps.slice(0, -1);
  s -= steps.reduce((a, st, i) => a + Math.abs(st.difficulty - tierFor(i, planned, split)), 0) / planned;
  s -= nonFinal.reduce((a, st) => a + Math.abs(st.pct - ideal), 0) / Math.max(1, nonFinal.length) / 25;
  s += (new Set(steps.map((st) => st.category)).size / planned) * variety;
  const grouped = steps.every((st) => st.group !== undefined);
  if (grouped) s += (new Set(steps.map(g)).size / planned) * 0.5 * variety;
  for (let i = 1; i < steps.length; i++) {
    if (steps[i].category === steps[i - 1].category) s -= 0.5 * variety;
    else if (grouped && g(steps[i]) === g(steps[i - 1])) s -= 0.2 * variety;
  }
  s -= steps.reduce((a, st) => a + st.usage, 0) * 0.1;
  s -= Math.abs(finalPool - 6.5) * 0.1;
  s += steps[steps.length - 1].difficulty === 4 ? 0.3 : 0;
  s += (steps.reduce((a, st) => a + st.sourceQuality, 0) / planned) * 0.2;
  s -= steps.filter((st) => st.leakage === 'medium').length * 0.3;
  return Math.round(s * 1000) / 1000;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const groupOf = (q: EngineQuestion) => q.group ?? q.category;

/** Most countries the non-final rounds after round `r` can still eliminate (sum of their tier caps). */
export function capacityAfter(cfg: ModeConfig, r: number, planned: number): number {
  let s = 0;
  for (let j = r + 1; j < planned - 1; j++) s += tierCap(cfg, tierFor(j, planned, cfg.tierSplit));
  return s;
}

/** Context for checking one question at one point of a sequence (shared by the search and the explorer). */
interface CheckCtx {
  size: number;
  cfg: ModeConfig;
  active: BitSet;
  round: number;
  planned: number;
  tier: Tier;
  cap: number;
  prevDifficulty: number | null;
  families: Set<string>;
  cats: Map<string, number>;
  minPct: number | null;
  maxPct: number | null;
  /** Most matching countries a non-final round may have (point budget). */
  maxRoundPenalty: number;
  mode: GameMode;
  continent: ContinentGroup | null;
  /** Area (Continents) or continent (World) of each pool country, by index. */
  groupOf: (string | null)[];
  /** Country id of each pool index. */
  ids: string[];
}

/**
 * The final round only uses curated final-round candidates for the mode (World pool, or the continent's pool).
 * Questions without pool flags (older data, tests) are treated as candidates so they keep working.
 */
export function inFinalPool(q: EngineQuestion, mode: GameMode, continent: ContinentGroup | null): boolean {
  if (q.finalWorld === undefined && q.finalContinents === undefined) return true;
  return mode === 'world' ? q.finalWorld === true : !!continent && (q.finalContinents ?? []).includes(continent);
}

function tierReason(cfg: ModeConfig, tier: Tier, d: number): RejectReason | null {
  if (difficultyAllowed(cfg, tier, d)) return null;
  return d > Math.max(...cfg.tierDifficulties[tier - 1]) ? 'tier_too_hard' : 'tier_too_easy';
}

/** Hard eligibility for a non-final round. Returns the reason it fails, or null with the elimination set. */
function checkRound(pq: PreparedQuestion, x: CheckCtx): { reason: RejectReason | null; elim: BitSet | null } {
  if (x.families.has(pq.q.family)) return { reason: 'family_already_used', elim: null };
  if ((x.cats.get(pq.q.category) ?? 0) >= x.cfg.maxPerCategory) return { reason: 'category_limit_reached', elim: null };
  const tr = tierReason(x.cfg, x.tier, pq.q.difficulty);
  if (tr) return { reason: tr, elim: null };
  if (x.prevDifficulty !== null && pq.q.difficulty < x.prevDifficulty - 1) return { reason: 'difficulty_drops_too_much', elim: null };
  if (pq.unknown.intersects(x.active)) return { reason: 'missing_data_for_active_country', elim: null };
  if (pq.borderline.intersects(x.active)) return { reason: 'borderline_value', elim: null };
  const elim = pq.match.and(x.active);
  const c = elim.count();
  if (c === 0) return { reason: 'eliminates_no_active_country', elim };
  const n = x.active.count();
  const pct = (c / n) * 100;
  if (x.minPct !== null && pct < x.minPct) return { reason: 'eliminates_too_few_pct', elim };
  if (x.maxPct !== null && pct > x.maxPct) return { reason: 'eliminates_too_many_pct', elim };
  if (c < x.cfg.minCount) return { reason: 'eliminates_too_few_countries', elim };
  if (c > x.cap || (x.cfg.capOnFullSet && pq.match.count() > x.cap)) return { reason: 'tier_cap_exceeded', elim };
  if (c > x.maxRoundPenalty) return { reason: 'round_penalty_too_high', elim };
  const rem = n - c;
  if (rem < x.cfg.finalPoolMin) return { reason: 'leaves_too_few_for_final', elim };
  if (rem - x.cfg.finalPoolMax > capacityAfter(x.cfg, x.round, x.planned)) return { reason: 'leaves_too_many_for_remaining_rounds', elim };
  return { reason: null, elim };
}

/** Hard eligibility for the final round: it must leave exactly the hidden country. */
/**
 * True when the hidden country is the only one from its area (Continents) or continent (World) left for the final
 * round, for example five Oceania countries and one South American one: the answer would be obvious.
 */
export function hiddenStandsOut(groupOf: readonly (string | null)[], decoys: readonly number[], hidden: number): boolean {
  const g = groupOf[hidden];
  return !!g && !decoys.some((i) => groupOf[i] === g);
}

/** Area used for the final-round check: continent in World, area inside the region in Continents. */
export function finalGroup(mode: GameMode, country: { id: string; continent: string | null }): string | null {
  return mode === 'world' ? country.continent : (COUNTRY_AREA[country.id] ?? null);
}

function checkFinal(pq: PreparedQuestion, x: CheckCtx, target: BitSet, hidden: number): RejectReason | null {
  if (hiddenStandsOut(x.groupOf, target.indices(), hidden)) return 'final_hidden_stands_out';
  if (x.mode === 'world' && worldFinalScattered([...target.indices(), hidden].map((i) => x.ids[i]), x.ids[hidden])) return 'final_pool_scattered';
  if (!inFinalPool(pq.q, x.mode, x.continent)) return 'not_in_final_pool';
  if (!finalDifficultyAllowed(x.cfg, pq.q.difficulty)) return 'final_difficulty_too_low';
  if (x.families.has(pq.q.family)) return 'family_already_used';
  if ((x.cats.get(pq.q.category) ?? 0) >= x.cfg.maxPerCategory) return 'category_limit_reached';
  if (x.prevDifficulty !== null && pq.q.difficulty < x.prevDifficulty - 1) return 'difficulty_drops_too_much';
  if (pq.unknown.intersects(x.active)) return 'missing_data_for_active_country';
  if (pq.borderline.intersects(x.active)) return 'borderline_value';
  if (!pq.match.and(x.active).equals(target)) return 'does_not_leave_only_hidden';
  if (target.count() > x.cap || (x.cfg.capOnFullSet && pq.match.count() > x.cap)) return 'tier_cap_exceeded';
  return null;
}

/**
 * Generates a challenge. The tier, cap, category and borderline rules are never relaxed: when no sequence fits, the
 * result fails and the report says which tier and pool ran out of questions.
 */
export function generateChallenge(input: GenerateInput): GenerateResult {
  return generateOnce(input);
}

function generateOnce(input: GenerateInput): GenerateResult {
  const config = input.config ?? DEFAULT_CONFIG;
  const prefs = input.preferences ?? {};
  const baseCfg = config.modes[input.mode];
  const report: GenerateReport = { hiddenTried: 0, nodesExplored: 0, solutionsFound: 0, failures: [] };
  const diag: SearchDiagnostics | null = input.diagnostics
    ? { rejects: {}, rejectsByTier: {}, rejectsByCategory: {}, overlap: 0, insufficient: 0, deadEndsByTier: {}, finalDeadEnds: 0 }
    : null;
  if (diag) report.diagnostics = diag;
  const TOO_FEW = new Set(['eliminates_no_active_country', 'eliminates_too_few_countries', 'eliminates_too_few_pct']);
  const noteReject = (pq: PreparedQuestion, tier: Tier, reason: string) => {
    if (!diag) return;
    diag.rejects[reason] = (diag.rejects[reason] ?? 0) + 1;
    const bt = (diag.rejectsByTier[tier] ??= {});
    bt[reason] = (bt[reason] ?? 0) + 1;
    diag.rejectsByCategory[pq.q.category] = (diag.rejectsByCategory[pq.q.category] ?? 0) + 1;
    if (TOO_FEW.has(reason)) {
      if (pq.match.count() >= cfg.minCount) diag.overlap++;
      else diag.insufficient++;
    }
  };
  if (!baseCfg) return { ok: false, reasons: ['mode_invalid'], report };
  if (input.mode === 'continent' && !input.continent) return { ok: false, reasons: ['continent_required'], report };
  // A fixed round count narrows the mode's range; it never goes outside it (the live rules still apply).
  const fixedRounds = prefs.rounds ? clamp(Math.round(prefs.rounds), baseCfg.minRounds, baseCfg.maxRounds) : null;
  const cfg: ModeConfig = fixedRounds ? { ...baseCfg, minRounds: fixedRounds, maxRounds: fixedRounds } : baseCfg;
  const variety = clamp(prefs.variety ?? 1, 0, 2);
  const novelty = clamp(prefs.novelty ?? 1, 0, 2);
  const dMin = prefs.difficultyMin ?? 1;
  const dMax = prefs.difficultyMax ?? 4;
  const weight = (q: EngineQuestion) => clamp(prefs.groupWeights?.[groupOf(q)] ?? 1, 0, 2);
  const allowed = new Set(cfg.allowedCategories);
  const poolName = input.mode === 'world' ? 'world' : (input.continent ?? '');

  const pool = initialPool(input.registry, input.mode, input.continent);
  const ids = pool.map((c) => c.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const groupOfIdx = pool.map((c) => finalGroup(input.mode, c));
  const size = ids.length;
  if (size < cfg.finalPoolMin + 1) return { ok: false, reasons: ['pool_too_small'], report };
  const full = BitSet.from(size, ids.map((_, i) => i));
  const memberCache = new Map<PreparedQuestion, number[]>();
  const membersOf = (pq: PreparedQuestion) => {
    let m = memberCache.get(pq);
    if (!m) memberCache.set(pq, (m = pq.match.indices()));
    return m;
  };
  const points = Math.max(1, Math.round(input.startingPoints ?? startingPointsFor(input.mode)));
  const budget = cfg.pointBudget;
  const maxRoundPenalty = Math.floor(points * budget.maxRoundShare);
  const softRoundPenalty = points * budget.softRoundShare;
  /** Ranking penalty for matching sets above the soft budget (in starting-point shares). */
  const budgetPenalty = (elimCount: number) => (elimCount > softRoundPenalty ? ((elimCount - softRoundPenalty) / points) * 2 : 0);

  const excluded: { q: EngineQuestion; reason: RejectReason }[] = [];
  const prefilter = (q: EngineQuestion): RejectReason | null => {
    if (!allowed.has(q.category)) return 'category_not_allowed';
    if (q.worldOnly && input.mode !== 'world') return 'world_only_question';
    if (q.leakageRisk === 'high') return 'leakage_high';
    if (q.leakageRisk === 'medium' && !cfg.allowMediumLeakage) return 'leakage_medium_not_allowed';
    if (!Number.isInteger(q.difficulty) || q.difficulty < 1 || q.difficulty > 4) return 'difficulty_invalid';
    if (q.difficulty < dMin || q.difficulty > dMax) return 'outside_difficulty_range';
    if (weight(q) === 0) return 'group_excluded';
    return null;
  };
  const bits = (list: readonly CountryId[] | undefined) =>
    BitSet.from(size, (list ?? []).map((id) => index.get(id)).filter((i): i is number => i !== undefined));
  const prepared: PreparedQuestion[] = [];
  for (const q of input.questions) {
    const r = prefilter(q);
    if (r) {
      excluded.push({ q, reason: r });
      continue;
    }
    const pq = { q, match: bits(q.matching), unknown: bits(q.unknown), borderline: bits(q.borderline) };
    if (pq.match.count() === 0) excluded.push({ q, reason: 'no_match_in_pool' });
    else prepared.push(pq);
  }
  prepared.sort((a, b) => (a.q.versionId < b.q.versionId ? -1 : 1));
  if (!prepared.length) return { ok: false, reasons: ['no_valid_questions'], report };

  const rng = createRng(`${input.seed}|${input.mode}|${input.continent ?? ''}`);
  let candidates: CountryId[];
  if (input.hiddenCountryId) {
    if (!index.has(input.hiddenCountryId)) return { ok: false, reasons: ['hidden_not_in_pool'], report };
    if (config.neverHidden.includes(input.hiddenCountryId)) return { ok: false, reasons: ['hidden_forbidden'], report };
    candidates = [input.hiddenCountryId];
  } else {
    // New hidden countries first: recent ones are only tried after every other candidate.
    const recent = new Set(input.recentHidden ?? []);
    const shuffled = shuffle(
      ids.filter((id) => !config.neverHidden.includes(id)),
      rng,
    );
    candidates = [...shuffled.filter((id) => !recent.has(id)), ...shuffled.filter((id) => recent.has(id))].slice(0, config.maxHiddenCandidates);
  }
  if (!candidates.length) return { ok: false, reasons: ['no_valid_hidden_country'], report };

  // World prefers the shortest valid puzzle (10 rounds first, then 11 ... 15); Continents picks a length at random.
  const lengths = Array.from({ length: cfg.maxRounds - cfg.minRounds + 1 }, (_, i) => cfg.minRounds + i);
  const plannedOptions = input.mode === 'world' ? lengths : shuffle(lengths, rng);
  const usage = input.usage ?? {};
  // Novelty is relative: a bounded penalty so heavily used (often essential) questions are deprioritised, not excluded.
  // Opening rounds weigh it double, so challenges start with new questions whenever possible.
  const maxUsage = Math.max(1, ...Object.values(usage));
  const usagePenalty = (id: string, r: number) => ((usage[id] ?? 0) / maxUsage) * 0.6 * novelty * (r < 2 ? 2 : 1);

  /**
   * Ranking of an eligible question (soft factors only; facts and completeness are hard checks above).
   * Returns the parts so the explorer can explain the choice.
   */
  const rankParts = (pq: PreparedQuestion, elimCount: number, n: number, r: number, planned: number, path: Step[]) => {
    const pct = (elimCount / n) * 100;
    const parts = {
      elimination: -Math.abs(pct - idealPct(size, planned)) / 20,
      difficulty: -Math.abs(pq.q.difficulty - tierFor(r, planned, cfg.tierSplit)) * 0.5,
      novelty: -usagePenalty(pq.q.questionId, r),
      source: pq.q.sourceQuality * 0.1,
      variety:
        (r && pq.q.category === path[r - 1].pq.q.category ? -0.6 * variety : 0) +
        (pq.q.group !== undefined
          ? (r && pq.q.group === path[r - 1].pq.q.group ? -0.3 * variety : 0) - path.filter((s) => s.pq.q.group === pq.q.group).length * 0.15 * variety
          : 0),
      leakage: pq.q.leakageRisk === 'medium' ? -0.3 : 0,
      preference: (weight(pq.q) - 1) * 0.5,
      pointBudget: -budgetPenalty(elimCount),
      feedback: ((pq.q.interest ?? 3) - 3) * 0.08 - Math.min(3, pq.q.reports ?? 0) * 0.15,
    };
    return { parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
  };

  // Same sum as rankParts, without allocations (hot path of the search).
  const rankTotal = (pq: PreparedQuestion, elimCount: number, n: number, r: number, planned: number, ideal: number, path: Step[]) => {
    const q = pq.q;
    let t =
      -Math.abs((elimCount / n) * 100 - ideal) / 20 -
      Math.abs(q.difficulty - tierFor(r, planned, cfg.tierSplit)) * 0.5 -
      usagePenalty(q.questionId, r) +
      q.sourceQuality * 0.1 -
      budgetPenalty(elimCount);
    if (r) {
      const prev = path[r - 1].pq.q;
      if (q.category === prev.category) t -= 0.6 * variety;
      if (q.group !== undefined) {
        if (q.group === prev.group) t -= 0.3 * variety;
        let same = 0;
        for (const st of path) if (st.pq.q.group === q.group) same++;
        t -= same * 0.15 * variety;
      }
    }
    if (q.leakageRisk === 'medium') t -= 0.3;
    t += (weight(q) - 1) * 0.5 + ((q.interest ?? 3) - 3) * 0.08 - Math.min(3, q.reports ?? 0) * 0.15;
    return t;
  };

  const ctxFor = (active: BitSet, r: number, planned: number, prevD: number | null, families: Set<string>, cats: Map<string, number>): CheckCtx => {
    const tier = tierFor(r, planned, cfg.tierSplit);
    return {
      size, cfg, active, round: r, planned, tier, cap: tierCap(cfg, tier), prevDifficulty: prevD, families, cats,
      minPct: prefs.minPct ?? null, maxPct: prefs.maxPct ?? null, maxRoundPenalty, mode: input.mode, continent: input.continent ?? null, groupOf: groupOfIdx, ids,
    };
  };

  type Solution = { steps: Step[]; hidden: CountryId; score: number; planned: number };
  let best: Solution | null = null;
  let hiddenWithSolutions = 0;
  let lastFinals = 0;
  /** Dead ends of the search: "round|planned" → how often no question fitted there. */
  const deadEnds = new Map<string, number>();

  for (const hidden of candidates) {
    if (report.nodesExplored >= config.maxTotalNodes) break;
    report.hiddenTried++;
    const h = index.get(hidden)!;
    const allQs = prepared.filter((pq) => !pq.match.has(h) && !pq.unknown.has(h));
    const allFinals = allQs.filter((pq) => finalDifficultyAllowed(cfg, pq.q.difficulty) && inFinalPool(pq.q, input.mode, input.continent ?? null) && (input.maxFinalUses === undefined || (usage[pq.q.questionId] ?? 0) <= input.maxFinalUses));
    const qs = allQs;
    // Least-used finals first, so the solution cap never hides the fresh ones.
    const finals = [...allFinals].sort((a, b) => (usage[a.q.questionId] ?? 0) - (usage[b.q.questionId] ?? 0));
    lastFinals = allFinals.length;
    if (!allFinals.length) {
      report.failures.push({ hidden, reason: 'no_final_question' });
      continue;
    }
    let nodes = 0;
    let spent = 0;
    const nodeLimit = config.maxNodesPerHidden;
    let exhausted = false;
    let found = 0;
    let localBest: Solution | null = null;

    const evaluate = (steps: Step[], planned: number) => {
      const diffs = steps.map((s) => s.pq.q.difficulty);
      if (!difficultyProgressionOk(diffs, cfg)) return;
      // Whole-sequence point budget: a sequence a typical player is expected to lose is not acceptable,
      // even when every round passes on its own.
      let typicalLoss = 0;
      for (const st of steps) typicalLoss += expectedRoundLoss(st.eliminated.count(), st.activeBefore.count(), TYPICAL);
      if (typicalLoss > points * budget.maxTypicalLossShare) {
        report.sequencesRejected = (report.sequencesRejected ?? 0) + 1;
        return;
      }
      const score = scoreSequence(
        steps.map((s) => ({
          difficulty: s.pq.q.difficulty,
          category: s.pq.q.category,
          group: s.pq.q.group,
          pct: (s.eliminated.count() / s.activeBefore.count()) * 100,
          usage: (usage[s.pq.q.questionId] ?? 0) * novelty,
          sourceQuality: s.pq.q.sourceQuality,
          leakage: s.pq.q.leakageRisk,
        })),
        size,
        steps[steps.length - 1].activeBefore.count(),
        variety,
        cfg.tierSplit,
      ) - Math.round((typicalLoss / points) * 1000) / 1000
        // A final question used before weighs much more than other reuse: each puzzle should end differently.
        - (usage[steps[steps.length - 1].pq.q.questionId] ?? 0) * FINAL_REUSE_PENALTY * novelty;
      found++;
      report.solutionsFound++;
      if (!localBest || score > localBest.score) localBest = { steps: [...steps], hidden, score, planned };
    };

    const dfs = (planned: number, ideal: number, active: BitSet, path: Step[], families: Set<string>, cats: Map<string, number>) => {
      if (nodes >= nodeLimit || found >= config.maxSolutionsPerHidden) return;
      nodes++;
      const r = path.length;
      const n = active.count();
      const prevD = r ? path[r - 1].pq.q.difficulty : null;
      const ctx = ctxFor(active, r, planned, prevD, families, cats);

      if (r === planned - 1) {
        // Final round: it must leave exactly the hidden country.
        if (n < cfg.finalPoolMin || n > cfg.finalPoolMax) return;
        const target = active.andNot(BitSet.from(size, [h]));
        // The final pool itself would make the hidden country obvious: no final question can fix that.
        if (hiddenStandsOut(groupOfIdx, target.indices(), h)) {
          if (diag) diag.finalDeadEnds++;
          return;
        }
        let any = false;
        for (const pq of finals) {
          if (checkFinal(pq, ctx, target, h)) continue;
          any = true;
          evaluate([...path, { pq, activeBefore: active, eliminated: target }], planned);
          if (found >= config.maxSolutionsPerHidden) return;
        }
        if (!any) {
          deadEnds.set(`${r}|${planned}`, (deadEnds.get(`${r}|${planned}`) ?? 0) + 1);
          if (diag) diag.finalDeadEnds++;
        }
        return;
      }

      const scored: { pq: PreparedQuestion; elim: BitSet; h: number }[] = [];
      for (const pq of qs) {
        const { reason, elim } = checkRound(pq, ctx);
        if (reason || !elim) {
          if (diag && reason) noteReject(pq, ctx.tier, reason);
          continue;
        }
        const hs = rankTotal(pq, elim.count(), n, r, planned, ideal, path) + rng() * 0.6; // seeded diversity
        scored.push({ pq, elim, h: hs });
      }
      if (!scored.length) {
        deadEnds.set(`${r}|${planned}`, (deadEnds.get(`${r}|${planned}`) ?? 0) + 1);
        if (diag) diag.deadEndsByTier[ctx.tier] = (diag.deadEndsByTier[ctx.tier] ?? 0) + 1;
        return;
      }
      scored.sort((a, b) => b.h - a.h);
      for (const { pq, elim } of scored.slice(0, config.branchFactor)) {
        const nextFamilies = new Set(families).add(pq.q.family);
        const nextCats = new Map(cats).set(pq.q.category, (cats.get(pq.q.category) ?? 0) + 1);
        path.push({ pq, activeBefore: active, eliminated: elim });
        dfs(planned, ideal, active.andNot(elim), path, nextFamilies, nextCats);
        path.pop();
        if (nodes >= nodeLimit || found >= config.maxSolutionsPerHidden) return;
      }
    };

    const slotCache = new Map<Tier, PreparedQuestion[]>();
    /** World questions a non-final round of tier t could use at all (difficulty, size on the full set, no unknowns). */
    const worldSlotQs = (t: Tier) => {
      let list = slotCache.get(t);
      if (!list) {
        const cap = Math.min(tierCap(cfg, t), maxRoundPenalty);
        list = allQs.filter((pq) => {
          const n = pq.match.count();
          return difficultyAllowed(cfg, t, pq.q.difficulty) && n >= cfg.minCount && n <= cap && !pq.unknown.intersects(full) && !pq.borderline.intersects(full);
        });
        slotCache.set(t, list);
      }
      return list;
    };

    /**
     * World: picks one question for each non-final round so that, together, they remove every country except the
     * hidden one and 4 to 7 countries of the final question f, with no repeated family and at most maxPerCategory
     * questions per category (f included). Simulated annealing over the whole set; null when it finds none.
     */
    const coverWorld = (f: PreparedQuestion, hIdx: number, planned: number): PreparedQuestion[] | null => {
      if (f.match.count() > tierCap(cfg, 4) || f.unknown.intersects(full) || f.borderline.intersects(full)) return null;
      // Only countries of f from the hidden country's zone may stay for the final round (worldFinalScattered); the
      // rest of f is removed by earlier rounds like any other country.
      const zone = AREA_ZONE[COUNTRY_AREA[ids[hIdx]] ?? ''];
      if (!zone) return null;
      const fIdx = membersOf(f).filter((i) => AREA_ZONE[COUNTRY_AREA[ids[i]] ?? ''] === zone);
      if (fIdx.length < cfg.finalPoolMin - 1) return null;
      // The hidden country needs at least one country of its own area among them.
      if (!fIdx.some((i) => COUNTRY_AREA[ids[i]] === COUNTRY_AREA[ids[hIdx]])) return null;
      const tiers = Array.from({ length: planned - 1 }, (_, r) => tierFor(r, planned, cfg.tierSplit));
      const slots = tiers.map((t) => worldSlotQs(t).filter((pq) => pq.q.family !== f.q.family));
      if (slots.some((x) => !x.length)) return null;
      const inF = new Uint8Array(size);
      for (const i of fIdx) inF[i] = 1;
      const cover = new Int16Array(size);
      let outLeft = size - fIdx.length - 1; // countries outside f and the hidden one not removed yet
      let inLeft = fIdx.length; // countries of f not removed yet
      const fam = new Map<string, number>([[f.q.family, 1]]);
      const cat = new Map<string, number>([[f.q.category, 1]]);
      let famDup = 0;
      let catOver = 0;
      const put = (pq: PreparedQuestion, d: 1 | -1) => {
        for (const i of membersOf(pq)) {
          if (d === 1 ? cover[i]++ === 0 : --cover[i] === 0) {
            if (inF[i]) inLeft -= d;
            else outLeft -= d;
          }
        }
        const fc = (fam.get(pq.q.family) ?? 0) + d;
        fam.set(pq.q.family, fc);
        if (d === 1 ? fc > 1 : fc >= 1) famDup += d;
        const cc = (cat.get(pq.q.category) ?? 0) + d;
        cat.set(pq.q.category, cc);
        if (d === 1 ? cc > cfg.maxPerCategory : cc >= cfg.maxPerCategory) catOver += d;
      };
      const cost = () =>
        outLeft * 2 + Math.max(0, cfg.finalPoolMin - 1 - inLeft) * 3 + Math.max(0, inLeft - (cfg.finalPoolMax - 1)) + famDup * 5 + catOver * 5;
      const sel = slots.map((x) => x[Math.floor(rng() * x.length)]);
      for (const pq of sel) put(pq, 1);
      let c = cost();
      let temp = 2;
      for (let it = 0; it < WORLD_COVER_ITERATIONS; it++) {
        if (c === 0) {
          const decoys = fIdx.filter((i) => cover[i] === 0);
          if (!hiddenStandsOut(groupOfIdx, decoys, hIdx) && !worldFinalScattered([...decoys, hIdx].map((i) => ids[i]), ids[hIdx])) return [...sel];
        }
        const k = Math.floor(rng() * sel.length);
        const old = sel[k];
        const next = slots[k][Math.floor(rng() * slots[k].length)];
        if (next === old) continue;
        put(old, -1);
        put(next, 1);
        sel[k] = next;
        const c2 = cost();
        if (c2 <= c || rng() < Math.exp((c - c2) / temp)) c = c2;
        else {
          put(next, -1);
          put(old, 1);
          sel[k] = old;
        }
        temp = Math.max(0.05, temp * 0.9995);
      }
      return null;
    };

    /** Puts a World set in round order (a few orders within each tier) and checks every round and the final. */
    const orderAndCheck = (set: PreparedQuestion[], f: PreparedQuestion, planned: number) => {
      const tiers = set.map((_, r) => tierFor(r, planned, cfg.tierSplit));
      for (let attempt = 0; attempt < 6 && found === 0; attempt++) {
        const order: PreparedQuestion[] = [];
        for (const t of [1, 2, 3, 4] as Tier[]) {
          const block = set.filter((_, r) => tiers[r] === t);
          // First the biggest questions first in each tier, then random orders.
          order.push(...(attempt === 0 ? block.sort((a, b) => b.match.count() - a.match.count()) : shuffle(block, rng)));
        }
        let active = full;
        const path: Step[] = [];
        const families = new Set<string>();
        const cats = new Map<string, number>();
        let ok = true;
        for (let r = 0; r < order.length; r++) {
          const ctx = ctxFor(active, r, planned, r ? path[r - 1].pq.q.difficulty : null, families, cats);
          const { reason, elim } = checkRound(order[r], ctx);
          if (reason || !elim) {
            if (diag && reason) noteReject(order[r], ctx.tier, reason);
            ok = false;
            break;
          }
          path.push({ pq: order[r], activeBefore: active, eliminated: elim });
          families.add(order[r].q.family);
          cats.set(order[r].q.category, (cats.get(order[r].q.category) ?? 0) + 1);
          active = active.andNot(elim);
        }
        if (!ok) continue;
        const ctx = ctxFor(active, order.length, planned, path[path.length - 1].pq.q.difficulty, families, cats);
        const target = active.andNot(BitSet.from(size, [h]));
        const why = checkFinal(f, ctx, target, h);
        if (why) {
          if (diag) diag.finalDeadEnds++;
          continue;
        }
        evaluate([...path, { pq: f, activeBefore: active, eliminated: target }], planned);
      }
    };

    for (const planned of plannedOptions) {
      // Quick feasibility: the caps of all non-final rounds must be able to bring the pool down to a final pool.
      if (size - cfg.finalPoolMax > capacityAfter(cfg, -1, planned)) {
        deadEnds.set(`0|${planned}`, (deadEnds.get(`0|${planned}`) ?? 0) + 1);
        continue;
      }
      if (input.mode === 'world') {
        // World works backwards from the end. With about 190 countries and mostly small questions, a round-by-round
        // search almost never clears every country but the final pool. So World first picks a final question, then
        // chooses the questions for the earlier rounds together (a local search over the whole set) so that they
        // remove every country except the hidden one and 4 to 7 of the final question's countries. The set is then
        // put in round order and every rule is checked exactly as before; nothing is relaxed.
        let lenSpent = 0;
        for (const f of shuffle(allFinals, rng).slice(0, WORLD_FINALS_PER_LENGTH)) {
          if (found > 0 || lenSpent >= config.maxNodesPerHidden || report.nodesExplored + spent + lenSpent >= config.maxTotalNodes) break;
          lenSpent += WORLD_COVER_COST;
          const set = coverWorld(f, h, planned);
          if (set) orderAndCheck(set, f, planned);
        }
        spent += lenSpent;
        // Each World length gets its own search budget; the shortest length with a valid puzzle wins.
        if (found > 0) break;
        if (lenSpent >= config.maxNodesPerHidden) exhausted = true;
        continue;
      }
      dfs(planned, idealPct(size, planned), full, [], new Set(), new Map());
      if (found >= config.maxSolutionsPerHidden || nodes >= config.maxNodesPerHidden) break;
    }
    nodes += spent;
    report.nodesExplored += nodes;
    if (!localBest) {
      report.failures.push({ hidden, reason: exhausted || nodes >= config.maxNodesPerHidden ? 'search_budget_exhausted' : 'no_valid_sequence' });
      continue;
    }
    hiddenWithSolutions++;
    const lb = localBest as Solution;
    if (!best || lb.score > best.score) best = lb;
    if (!input.hiddenCountryId && hiddenWithSolutions >= 4) break;
  }

  const tc = (q: EngineQuestion, eliminated: number, n: number, reason: RejectReason | null, rank?: number): TraceCandidate => ({
    versionId: q.versionId,
    statement: q.statement,
    category: q.category,
    group: groupOf(q),
    difficulty: q.difficulty,
    eliminated,
    pct: n ? Math.round((eliminated / n) * 1000) / 10 : 0,
    reason,
    ...(rank !== undefined ? { rank: Math.round(rank * 100) / 100 } : {}),
  });
  const baseTrace = (planned: number): GenerateTrace => ({
    poolSize: size,
    plannedRounds: planned,
    excluded: excluded.map((e) => tc(e.q, 0, size, e.reason)),
    finalCandidates: lastFinals,
    rounds: [],
    categoryDistribution: {},
    groupDistribution: {},
    difficulty: [],
  });

  if (!best) {
    // Say which tier and pool ran out: the round where the search most often found no usable question.
    let worst: [string, number] | null = null;
    for (const e of deadEnds) if (!worst || e[1] > worst[1]) worst = e;
    const [round, planned] = worst ? worst[0].split('|').map(Number) : [cfg.maxRounds - 1, cfg.maxRounds];
    const tier = worst ? tierFor(round, planned, cfg.tierSplit) : 4;
    const usable = prepared.filter((pq) => difficultyAllowed(cfg, tier, pq.q.difficulty) && pq.match.count() >= cfg.minCount).length;
    report.exhausted = { tier, pool: poolName, round: round + 1, plannedRounds: planned, usable };
    return {
      ok: false,
      reasons: ['no_valid_sequence_for_any_candidate', `tier_${tier}_ran_out_in_${poolName}_pool`],
      report,
      ...(input.trace ? { trace: baseTrace(planned) } : {}),
    };
  }
  const b = best as Solution;
  const planned = b.planned;
  const ideal = idealPct(size, planned);
  const rounds: ChallengeRound[] = b.steps.map((s, i) => ({
    roundNo: i + 1,
    versionId: s.pq.q.versionId,
    activeBefore: s.activeBefore.indices().map((i2) => ids[i2]),
    eliminated: s.eliminated.indices().map((i2) => ids[i2]),
    difficulty: s.pq.q.difficulty,
    category: s.pq.q.category,
  }));
  const snapshot: ChallengeSnapshot = {
    mode: input.mode,
    continent: input.mode === 'continent' ? (input.continent ?? null) : null,
    hiddenCountryId: b.hidden,
    initialCountryIds: ids,
    rounds,
    seed: input.seed,
    generatorVersion: config.generatorVersion,
    score: b.score,
  };

  let trace: GenerateTrace | undefined;
  if (input.trace) {
    // Replay the chosen sequence and re-check every question at every round with the same rules (read-only).
    trace = baseTrace(planned);
    const h = index.get(b.hidden)!;
    const families = new Set<string>();
    const cats = new Map<string, number>();
    trace.startingPoints = points;
    trace.typicalExpectedLoss =
      Math.round(b.steps.reduce((a, st) => a + expectedRoundLoss(st.eliminated.count(), st.activeBefore.count(), TYPICAL), 0) * 10) / 10;
    b.steps.forEach((step, r) => {
      const path = b.steps.slice(0, r);
      const active = step.activeBefore;
      const n = active.count();
      const isFinal = r === b.steps.length - 1;
      const ctx = ctxFor(active, r, planned, r ? b.steps[r - 1].pq.q.difficulty : null, families, cats);
      const target = active.andNot(BitSet.from(size, [h]));
      const eligible: TraceCandidate[] = [];
      const rejected: TraceCandidate[] = [];
      for (const pq of prepared) {
        const elimCount = pq.match.and(active).count();
        let reason: RejectReason | null;
        if (pq.match.has(h)) reason = 'eliminates_hidden';
        else if (pq.unknown.has(h)) reason = 'hidden_data_missing';
        else reason = isFinal ? checkFinal(pq, ctx, target, h) : checkRound(pq, ctx).reason;
        if (reason) rejected.push(tc(pq.q, elimCount, n, reason));
        else eligible.push(tc(pq.q, elimCount, n, null, rankParts(pq, elimCount, n, r, planned, path).total));
      }
      eligible.sort((a, c) => (c.rank ?? 0) - (a.rank ?? 0));
      const q = step.pq.q;
      const elimCount = step.eliminated.count();
      const { parts } = rankParts(step.pq, elimCount, n, r, planned, path);
      const why: string[] = [];
      const pct = Math.round((elimCount / n) * 1000) / 10;
      if (isFinal) why.push(`Final round: it leaves exactly the hidden country out of ${n} (${eligible.length} question(s) could do this).`);
      else why.push(`Eliminates ${elimCount} of ${n} (${pct}%), target about ${Math.round(ideal)}% for an even shrink.`);
      why.push(`Difficulty ${q.difficulty} in a tier ${ctx.tier} round (allowed: ${cfg.tierDifficulties[ctx.tier - 1].join(' or ')}; at most ${ctx.cap} countries).`);
      if (r && groupOf(q) !== groupOf(b.steps[r - 1].pq.q)) why.push(`Changes topic (${groupOf(b.steps[r - 1].pq.q)} → ${groupOf(q)}).`);
      if (!isFinal) {
        why.push(
          `Point budget: missing every match would cost ${elimCount} of ${points} starting points (limit ${maxRoundPenalty}${parts.pointBudget < 0 ? '; above the preferred ' + Math.floor(softRoundPenalty) + ', so it was ranked lower' : ''}).`,
        );
      }
      if (parts.novelty < -0.05) why.push('Used before in other challenges, but still the best fit here.');
      else why.push('Not used much before (novelty).');
      if (q.sourceQuality >= 3) why.push('Official statistics source (highest source quality).');
      if (parts.preference > 0) why.push('Its group is preferred in this simulation.');
      if ((q.reports ?? 0) > 0) why.push(`Has ${q.reports} open player report(s): ranked lower.`);
      if (!isFinal) {
        const better = eligible.findIndex((e) => e.versionId === q.versionId);
        if (better > 0) why.push(`Ranked #${better + 1} at this point; the whole-sequence search picked it because the higher-ranked options led to a weaker or impossible finish.`);
      }
      trace!.rounds.push({
        roundNo: r + 1,
        isFinal,
        activeBefore: n,
        eliminated: elimCount,
        remaining: n - elimCount,
        pct,
        tier: ctx.tier,
        cap: ctx.cap,
        idealPct: Math.round(ideal * 10) / 10,
        chosen: tc(q, elimCount, n, null),
        why,
        eligible,
        rejected,
      });
      families.add(q.family);
      cats.set(q.category, (cats.get(q.category) ?? 0) + 1);
      trace!.categoryDistribution[q.category] = (trace!.categoryDistribution[q.category] ?? 0) + 1;
      trace!.groupDistribution[groupOf(q)] = (trace!.groupDistribution[groupOf(q)] ?? 0) + 1;
      trace!.difficulty.push(q.difficulty);
    });
  }

  const errors = validateSnapshot(snapshot, input.questions, input.registry, config, points);
  if (errors.length) return { ok: false, reasons: errors, report, ...(trace ? { trace } : {}) };
  return { ok: true, snapshot, report, ...(trace ? { trace } : {}) };
}

/**
 * Independent validation of a challenge snapshot (also mirrored in SQL by
 * admin_save_challenge). Returns a list of error codes; empty means valid.
 */
export function validateSnapshot(
  s: ChallengeSnapshot,
  questions: readonly EngineQuestion[],
  registry: readonly RegistryCountry[],
  config: GeneratorConfig = DEFAULT_CONFIG,
  /** When given, the point-budget checks also run (per-round limit and the whole-sequence typical-player check). */
  startingPoints?: number,
): string[] {
  const errors: string[] = [];
  const cfg = config.modes[s.mode];
  if (!cfg) return ['mode_invalid'];
  const pool = initialPool(registry, s.mode, s.continent).map((c) => c.id);
  const poolSet = new Set(pool);
  const byVersion = new Map(questions.map((q) => [q.versionId, q]));
  if (s.initialCountryIds.length !== pool.length || s.initialCountryIds.some((id) => !poolSet.has(id))) errors.push('initial_pool_mismatch');
  if (!poolSet.has(s.hiddenCountryId)) errors.push('hidden_not_playable_in_pool');
  if (config.neverHidden.includes(s.hiddenCountryId)) errors.push('hidden_forbidden');
  if (s.rounds.length < cfg.minRounds || s.rounds.length > cfg.maxRounds) errors.push('round_count_out_of_range');

  let active = new Set(pool);
  const families = new Set<string>();
  const diffs: number[] = [];
  let typicalLoss = 0;
  s.rounds.forEach((r, i) => {
    const q = byVersion.get(r.versionId);
    if (!q) {
      errors.push(`round_${i + 1}_question_missing`);
      return;
    }
    if (q.leakageRisk === 'high') errors.push(`round_${i + 1}_leakage_high`);
    if (!cfg.allowedCategories.includes(q.category)) errors.push(`round_${i + 1}_category_not_allowed`);
    if (q.worldOnly && s.mode !== 'world') errors.push(`round_${i + 1}_world_only_question`);
    const tier = tierFor(i, s.rounds.length, cfg.tierSplit);
    const tr = tierReason(cfg, tier, q.difficulty);
    if (tr) errors.push(`round_${i + 1}_${tr}`);
    if (i === s.rounds.length - 1 && !tr && !finalDifficultyAllowed(cfg, q.difficulty)) errors.push(`round_${i + 1}_tier_too_easy`);
    if ((q.borderline ?? []).some((id) => active.has(id))) errors.push(`round_${i + 1}_borderline_value`);
    if (families.has(q.family)) errors.push(`round_${i + 1}_family_repeated`);
    families.add(q.family);
    diffs.push(q.difficulty);
    const before = [...active].sort();
    if (before.join() !== [...r.activeBefore].sort().join()) errors.push(`round_${i + 1}_active_mismatch`);
    if (q.unknown.some((id) => active.has(id))) errors.push(`round_${i + 1}_missing_data_in_pool`);
    const elim = q.matching.filter((id) => active.has(id)).sort();
    if (elim.join() !== [...r.eliminated].sort().join()) errors.push(`round_${i + 1}_elimination_mismatch`);
    if (!elim.length) errors.push(`round_${i + 1}_eliminates_zero`);
    if (elim.includes(s.hiddenCountryId)) errors.push(`round_${i + 1}_eliminates_hidden`);
    if (elim.length > tierCap(cfg, tier) || (cfg.capOnFullSet && q.matching.filter((id) => poolSet.has(id)).length > tierCap(cfg, tier)))
      errors.push(`round_${i + 1}_tier_cap_exceeded`);
    if (startingPoints !== undefined) {
      if (i < s.rounds.length - 1 && elim.length > Math.floor(startingPoints * cfg.pointBudget.maxRoundShare)) errors.push(`round_${i + 1}_penalty_too_high`);
      typicalLoss += expectedRoundLoss(elim.length, before.length, TYPICAL);
    }
    if (i === s.rounds.length - 1) {
      const byId = new Map(registry.map((c) => [c.id, c]));
      const grp = (id: string) => (byId.has(id) ? finalGroup(s.mode, byId.get(id)!) : null);
      const g = grp(s.hiddenCountryId);
      if (g && !before.some((id) => id !== s.hiddenCountryId && grp(id) === g)) errors.push('final_hidden_stands_out');
      if (s.mode === 'world' && worldFinalScattered(before, s.hiddenCountryId)) errors.push('final_pool_scattered');
      if (before.length < cfg.finalPoolMin) errors.push('final_pool_too_small');
      if (before.length > cfg.finalPoolMax) errors.push('final_pool_too_large');
    }
    active = new Set([...active].filter((id) => !elim.includes(id)));
  });
  if (!(active.size === 1 && active.has(s.hiddenCountryId))) errors.push('final_not_single_hidden');
  for (const id of config.neverHidden) if (poolSet.has(id) && active.has(id)) errors.push(`${id.toLowerCase()}_not_eliminated`);
  if (diffs.length === s.rounds.length && !difficultyProgressionOk(diffs, cfg)) errors.push('difficulty_progression_invalid');
  if (startingPoints !== undefined && typicalLoss > startingPoints * cfg.pointBudget.maxTypicalLossShare) errors.push('sequence_point_budget_exceeded');
  return [...new Set(errors)];
}

/**
 * Continents variety (Ahmad 2026-12-03): tries unused final questions first, then ones used once, twice, and only then
 * any final. Usage must be counted by question id.
 */
export function generateChallengeVaried(input: GenerateInput): GenerateResult {
  let r = generateChallenge({ ...input, maxFinalUses: 0 });
  for (const m of [1, 2, undefined]) {
    if (r.ok) break;
    r = generateChallenge({ ...input, maxFinalUses: m });
  }
  return r;
}
