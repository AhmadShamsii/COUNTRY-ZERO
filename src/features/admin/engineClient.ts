import type { GenerateInput, GenerateResult } from '@/lib/engine/generator';
import { REJECT_REASON_TEXT, type RejectReason } from '@/lib/engine/generator';
import { COUNTRIES } from '@/features/countries/registry';
import type { EngineQuestion } from '@/lib/engine/types';

/** Runs the real generator in a web worker (read-only: it never touches the database). */
export function runEngine(input: Omit<GenerateInput, 'registry'>): Promise<{ result: GenerateResult; ms: number }> {
  const registry = COUNTRIES.map((c) => ({ id: c.id, name: c.name, continent: c.continent, playable: c.playable }));
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      resolve(e.data);
      w.terminate();
    };
    w.onerror = (e) => {
      reject(new Error(e.message));
      w.terminate();
    };
    w.postMessage({ ...input, registry });
  });
}

export const usageOf = (pool: (EngineQuestion & { usage: number })[]) => Object.fromEntries(pool.map((q) => [q.questionId, q.usage]));

const FIXED: Record<string, string> = {
  continent_required: 'Pick a continent for Continent mode.',
  pool_too_small: 'Too few playable countries in this pool for a final round.',
  no_valid_questions: 'No published question can be used with these settings (check the difficulty range and group weights).',
  hidden_not_in_pool: 'The chosen hidden country is not in this mode’s pool.',
  hidden_forbidden: 'This country can never be the hidden country (Israel is playable but never hidden).',
  no_valid_hidden_country: 'No country can be the hidden country.',
  no_valid_sequence_for_any_candidate: 'No valid sequence was found for any hidden country tried. Usually there are not enough suitable final-round questions or mid-game questions with the right elimination share.',
  no_final_question: 'No hard question leaves this hidden country standing, so no final round is possible.',
  search_budget_exhausted: 'The search gave up before finding a sequence (budget reached).',
  no_valid_sequence: 'Every path ran out of suitable questions.',
  initial_pool_mismatch: 'The starting countries do not match the mode’s pool.',
  hidden_not_playable_in_pool: 'The hidden country is not playable in this pool.',
  round_count_out_of_range: 'The number of rounds is outside the allowed range.',
  final_pool_too_small: 'Too few countries are left before the final round.',
  final_pool_too_large: 'Too many countries are left before the final round.',
  final_not_single_hidden: 'The sequence does not end with exactly the hidden country.',
  difficulty_progression_invalid: 'Difficulty does not rise as the game goes on.',
  mode_invalid: 'Unknown mode.',
};
const ROUND: Record<string, string> = {
  question_missing: 'uses a question that is not in the published pool',
  leakage_high: 'uses a high-leakage question',
  family_repeated: 'repeats a question family',
  active_mismatch: 'has a different active set than expected',
  missing_data_in_pool: 'uses a question with missing data for an active country',
  elimination_mismatch: 'eliminates different countries than the question’s answer set',
  eliminates_zero: 'eliminates no country',
  eliminates_hidden: 'eliminates the hidden country',
  category_not_allowed: 'uses a category that is not on the allowed list',
  tier_too_hard: 'uses a question harder than its tier allows',
  tier_too_easy: 'uses a question more than one level easier than its tier',
  tier_cap_exceeded: 'eliminates more countries than its tier allows',
  borderline_value: 'uses a number question with a country too close to the cutoff',
  penalty_too_high: 'can cost more points than the round budget allows',
  difficulty_drops_too_much: 'drops more than one difficulty level',
  question_not_current_published: 'uses a question that is no longer published',
};
const TIER_NAME = ['', 'easy', 'medium', 'hard', 'extra hard'];

/** Human text for any generator failure, validation or rejection code. */
export function engineText(code: string): string {
  if (FIXED[code]) return FIXED[code];
  if (code in REJECT_REASON_TEXT) return REJECT_REASON_TEXT[code as RejectReason];
  const t = /^tier_(\d)_ran_out_in_(.+)_pool$/.exec(code);
  if (t) return `Ran out of tier ${t[1]} (${TIER_NAME[Number(t[1])]}) questions in the ${t[2].replace(/_/g, ' ')} pool. Add or publish more questions for that tier; the rules are never relaxed.`;
  const m = /^round_(\d+)_(.+)$/.exec(code);
  if (m && ROUND[m[2]]) return `Round ${m[1]} ${ROUND[m[2]]}.`;
  if (/_not_eliminated$/.test(code)) return `${code.split('_')[0].toUpperCase()} must be eliminated before the end.`;
  return code.replace(/_/g, ' ');
}

/** The checks every saved challenge must pass (shown as a checklist when a preview is valid). */
export const VALIDATION_CHECKS = [
  'No question eliminates the hidden country',
  'Every question uses a published version with a complete answer set (no missing data for active countries)',
  'Every round eliminates at least one active country',
  'All country ids are canonical and playable in this pool',
  'The pool never empties early, and the final round starts with 5 to 8 countries',
  'Each round uses its tier: easy rounds first (40%), then medium (30%), hard (20%) and extra hard (last 10%)',
  'No round eliminates more countries than its tier allows, and every question is from an allowed category',
  'No number question has a country in play within 5% of its cutoff',
  'The final round leaves exactly one country: the hidden one',
  'The hidden country is playable and allowed to be hidden',
  'No question family is used twice; difficulty rises through the game',
];
