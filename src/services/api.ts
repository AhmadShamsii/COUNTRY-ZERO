/**
 * Typed wrappers around the Supabase RPCs. Every response is validated with Zod so
 * that unexpected server data fails loudly instead of rendering garbage.
 */
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { toAppError } from '@/lib/errors';

const i18nMap = z.record(z.string(), z.string()).catch({});
const ids = z.array(z.string());

export const currentRoundSchema = z.object({
  round_no: z.number(),
  statement: z.string(),
  statement_i18n: i18nMap,
  category_id: z.string(),
  difficulty: z.number(),
  active_ids: ids,
});
export const historyRoundSchema = z.object({
  round_no: z.number(),
  statement: z.string(),
  statement_i18n: i18nMap,
  category_id: z.string(),
  difficulty: z.number(),
  explanation: z.string().nullable(),
  explanation_i18n: i18nMap,
  source_name: z.string().nullable(),
  source_url: z.string().nullable(),
  reference_period: z.string().nullable(),
  selected: ids,
  correct: ids,
  missed: ids,
  incorrect: ids,
  points_lost: z.number(),
  remaining_after: z.number(),
});
export const attemptSchema = z.object({
  id: z.string(),
  challenge_id: z.string(),
  schedule_date: z.string(),
  slot: z.number(),
  mode: z.enum(['world', 'continent']),
  continent: z.string().nullable(),
  initial_count: z.number(),
  status: z.enum(['in_progress', 'won', 'lost']),
  is_recovery: z.boolean(),
  current_round: z.number(),
  round_count: z.number(),
  mistakes_remaining: z.number(),
  correct_count: z.number(),
  missed_count: z.number(),
  incorrect_count: z.number(),
  score: z.number().nullable(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  completion_ms: z.number().nullable(),
  current: currentRoundSchema.nullable(),
  history: z.array(historyRoundSchema),
  remaining_ids: ids.nullable(),
  hidden_country_id: z.string().nullable(),
  last_slot: z.number(),
  server_now: z.string(),
});
export type AttemptView = z.infer<typeof attemptSchema>;
export type HistoryRound = z.infer<typeof historyRoundSchema>;

export const outcomeSchema = z.object({ round_no: z.number(), correct: ids, missed: ids, incorrect: ids, points_lost: z.number() });
export type RoundOutcome = z.infer<typeof outcomeSchema>;
const submitSchema = z.object({ replayed: z.boolean(), outcome: outcomeSchema, attempt: attemptSchema });

const slotSchema = z.object({
  slot: z.number(),
  challenge_id: z.string(),
  mode: z.enum(['world', 'continent']),
  continent: z.string().nullable(),
  round_count: z.number(),
  initial_count: z.number(),
  attempt_status: z.enum(['in_progress', 'won', 'lost']).nullable().optional(),
  attempt_id: z.string().nullable().optional(),
  score: z.number().nullable().optional(),
  block_reason: z.string().nullable(),
});
export const homeSchema = z.object({
  server_now: z.string(),
  today: z.string(),
  timezone: z.string(),
  cooldown_until: z.string().nullable(),
  cooldown_reason: z.string().nullable(),
  active_attempt: z.object({ id: z.string(), challenge_id: z.string(), schedule_date: z.string(), slot: z.number(), current_round: z.number(), round_count: z.number() }).nullable(),
  today_slots: z.array(slotSchema),
  next: slotSchema.nullable(),
  recovery_days: z.number(),
});
export type HomeData = z.infer<typeof homeSchema>;

export const calendarSchema = z.object({
  today: z.string(),
  recovery_days: z.number(),
  days: z.array(z.object({ date: z.string(), challenge_count: z.number(), attempts: z.array(z.object({ slot: z.number(), status: z.enum(['in_progress', 'won', 'lost']), score: z.number().nullable() })) })),
});
export type CalendarData = z.infer<typeof calendarSchema>;

export const daySchema = z.object({
  date: z.string(),
  today: z.string(),
  published: z.boolean(),
  cooldown_until: z.string().nullable().optional(),
  slots: z.array(
    slotSchema.omit({ attempt_status: true, attempt_id: true, score: true }).extend({
      attempt: z
        .object({ id: z.string(), status: z.enum(['in_progress', 'won', 'lost']), score: z.number().nullable(), mistakes_remaining: z.number(), is_recovery: z.boolean(), finished_at: z.string().nullable(), correct_count: z.number(), missed_count: z.number(), incorrect_count: z.number() })
        .nullable(),
    }),
  ),
});
export type DayData = z.infer<typeof daySchema>;

export const leaderboardSchema = z.object({
  kind: z.string(),
  from: z.string(),
  to: z.string(),
  rows: z.array(z.object({ rank: z.number(), display_name: z.string(), total: z.number(), wins: z.number(), played: z.number(), is_me: z.boolean() })),
  me: z.object({ rank: z.number(), total: z.number(), wins: z.number(), played: z.number() }).nullable(),
});
export type LeaderboardData = z.infer<typeof leaderboardSchema>;

export const statsSchema = z.object({
  played: z.number(),
  won: z.number(),
  lost: z.number(),
  best_score: z.number().nullable(),
  average_score: z.number().nullable(),
  streak: z.number(),
  perfect_games: z.number(),
});

export async function rpc<T>(fn: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  let data: unknown;
  try {
    const res = await supabase.rpc(fn, args);
    if (res.error) throw res.error;
    data = res.data;
  } catch (e) {
    throw toAppError(e);
  }
  return schema.parse(data);
}

export const api = {
  home: () => rpc('get_home', {}, homeSchema),
  calendar: (from: string, to: string) => rpc('get_calendar', { p_from: from, p_to: to }, calendarSchema),
  day: (date: string) => rpc('get_day', { p_date: date }, daySchema),
  startAttempt: (challengeId: string) => rpc('start_attempt', { p_challenge_id: challengeId }, attemptSchema),
  attempt: (id: string) => rpc('get_attempt', { p_attempt_id: id }, attemptSchema),
  submitRound: (attemptId: string, roundNo: number, selected: string[], requestId: string) =>
    rpc('submit_round', { p_attempt_id: attemptId, p_round_no: roundNo, p_selected: selected, p_request_id: requestId }, submitSchema),
  leaderboard: (kind: 'daily' | 'weekly', date: string) => rpc('get_leaderboard', { p_kind: kind, p_date: date }, leaderboardSchema),
  myStats: () => rpc('get_my_stats', {}, statsSchema),
  challengePublic: (id: string) =>
    rpc('get_challenge_public', { p_id: id }, z.object({ challenge_id: z.string(), schedule_date: z.string(), slot: z.number(), mode: z.string(), continent: z.string().nullable(), round_count: z.number(), initial_count: z.number() }).nullable()),
  updateProfile: (displayName: string, language: string, timezone: string) =>
    rpc('update_profile', { p_display_name: displayName, p_language: language, p_timezone: timezone }, z.object({ display_name: z.string(), language: z.string(), timezone: z.string() }).passthrough()),
};
