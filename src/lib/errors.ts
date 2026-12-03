/** Maps server error messages (raised in SQL) to stable, translatable codes. */
export const KNOWN_ERRORS = [
  'not_authenticated', 'forbidden', 'cooldown_active', 'already_attempted', 'expired', 'not_yet_available', 'locked',
  'other_attempt_in_progress', 'not_published', 'round_out_of_order', 'attempt_finished', 'invalid_selection', 'rate_limited',
  'not_found', 'timezone_change_too_soon', 'timezone_invalid', 'display_name_invalid',
  'final_must_leave_one', 'continent_invalid', 'no_challenge_available',
  'claim_invalid', 'still_guest', 'not_guest', 'already_reported', 'report_invalid', 'report_explanation_invalid',
  'report_url_invalid', 'feedback_invalid', 'puzzle_retired', 'mode_unavailable',
] as const;
export type ErrorCode = (typeof KNOWN_ERRORS)[number] | 'network' | 'unknown';

// Longest first, so a longer code is not reported as a shorter one it starts with.
const BY_LENGTH = [...KNOWN_ERRORS].sort((a, b) => b.length - a.length);

export class AppError extends Error {
  constructor(public code: ErrorCode, public detail?: string) {
    super(code);
  }
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const msg = String((e as { message?: string })?.message ?? e ?? '');
  for (const code of BY_LENGTH) if (msg.includes(code)) return new AppError(code, msg);
  if (/permission denied|42501/i.test(msg)) return new AppError('forbidden', msg);
  if (/fetch|network|Failed to fetch|NetworkError|timeout/i.test(msg)) return new AppError('network', msg);
  return new AppError('unknown', msg);
}
