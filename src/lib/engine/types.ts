export type CountryId = string;
/** The four Continents Mode regions (2026-11-25): Oceania plays with the Americas. */
export type ContinentGroup = 'asia' | 'europe' | 'africa' | 'americas_oceania';
export const CONTINENT_GROUPS: ContinentGroup[] = ['asia', 'europe', 'africa', 'americas_oceania'];
export type GameMode = 'world' | 'continent';
export type LeakageRisk = 'low' | 'medium' | 'high';

export interface RegistryCountry {
  id: CountryId;
  name: string;
  continent: ContinentGroup | null;
  playable: boolean;
}

export type FactValue = number | boolean | string[];
export interface FactRecord {
  v: FactValue;
  src: string;
  year: number | null;
}
export type FactTable = Record<CountryId, Record<string, FactRecord>>;

export type RuleOperator =
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'eq'
  | 'neq'
  | 'is_true'
  | 'is_false'
  | 'contains'
  | 'not_contains';

export interface AttributeRule {
  attribute: string;
  operator: RuleOperator;
  value?: number | string | null;
  value2?: number | null;
}

/** A published, immutable question version as the generator sees it. */
export interface EngineQuestion {
  versionId: string;
  questionId: string;
  statement: string;
  category: string;
  difficulty: number;
  family: string;
  leakageRisk: LeakageRisk;
  sourceQuality: number; // 1 (weak) .. 3 (official statistics)
  matching: CountryId[];
  unknown: CountryId[];
  /**
   * For questions built from a numeric rule (gt, gte, lt, lte, between): the countries whose value is within the
   * borderline share (5%) of a cutoff. Filled when questions are loaded; a round may not use the question while any of
   * them is still in play.
   */
  borderline?: CountryId[];
  /** Category group from the data-driven taxonomy (falls back to the category). Used for variety. */
  group?: string;
  /** Admin's interest rating 1..5 (secondary ranking signal, never a fact). */
  interest?: number | null;
  /** Open player reports on this question (secondary signal: reported questions are deprioritised). */
  reports?: number;
  /** Curated final-round pools (World, and per continent). Undefined = no pool data (treated as a candidate). */
  finalWorld?: boolean;
  /** Big question (21 to 35 answers) used only in World; its region parts serve Continents (2026-12-03). */
  worldOnly?: boolean;
  finalContinents?: ContinentGroup[];
}

export interface ChallengeRound {
  roundNo: number;
  versionId: string;
  activeBefore: CountryId[];
  eliminated: CountryId[];
  difficulty: number;
  category: string;
}

export interface ChallengeSnapshot {
  mode: GameMode;
  continent: ContinentGroup | null;
  hiddenCountryId: CountryId;
  initialCountryIds: CountryId[];
  rounds: ChallengeRound[];
  seed: string;
  generatorVersion: string;
  score: number;
}
