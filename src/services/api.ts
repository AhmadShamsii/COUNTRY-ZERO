/**
 * Typed wrappers around the Supabase RPCs. Every response is validated with Zod so
 * that unexpected server data fails loudly instead of rendering garbage.
 */
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { toAppError } from '@/lib/errors';

const i18nMap = z.record(z.string(), z.string()).catch({});
const ids = z.array(z.string());
export const glossarySchema = z.array(z.object({ term: z.string(), meaning: z.string() })).catch([]);
export type Glossary = z.infer<typeof glossarySchema>;

export const currentRoundSchema = z.object({
  round_no: z.number(),
  statement: z.string(),
  statement_i18n: i18nMap,
  category_id: z.string(),
  difficulty: z.number(),
  active_ids: ids,
  is_final: z.boolean().catch(false),
  glossary: glossarySchema.optional(),
});
export const historyRoundSchema = z.object({
  round_no: z.number(),
  question_id: z.string().nullable().optional(),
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
  eliminated: ids.optional(),
  active_before_count: z.number().optional(),
  remaining_count: z.number().optional(),
  points_lost: z.number(),
  glossary: glossarySchema.optional(),
  remaining_after: z.number(),
});
export const attemptSchema = z.object({
  id: z.string(),
  challenge_id: z.string(),
  kind: z.enum(['daily', 'continent']).catch('daily'),
  schedule_date: z.string().nullable(),
  slot: z.number().nullable(),
  mode: z.enum(['world', 'continent']),
  continent: z.string().nullable(),
  initial_count: z.number(),
  status: z.enum(['in_progress', 'won', 'lost']),
  is_recovery: z.boolean(),
  current_round: z.number(),
  round_count: z.number(),
  starting_points: z.number().catch(50),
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
  end_reason: z.enum(['won', 'out_of_points', 'wrong_final_country', 'lost']).nullable().optional(),
  final_country_id: z.string().nullable().optional(),
  last_slot: z.number().nullable().optional(),
  puzzle_no: z.number().nullable().optional(),
  mystery: z.boolean().optional().catch(false),
  server_now: z.string(),
});
export type AttemptView = z.infer<typeof attemptSchema>;
export type HistoryRound = z.infer<typeof historyRoundSchema>;

export const outcomeSchema = z.object({
  round_no: z.number(),
  correct: ids,
  missed: ids,
  incorrect: ids,
  eliminated: ids.optional(),
  remaining_count: z.number().optional(),
  remaining_after: z.number().optional(),
  points_lost: z.number(),
});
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
  puzzle_no: z.number().nullable().optional(),
  mystery: z.boolean().optional().catch(false),
});
const dueSchema = z.object({ mode: z.enum(['world', 'continent']), continent: z.string().nullable(), mystery: z.boolean() });
export type DailyDue = z.infer<typeof dueSchema>;
export const homeSchema = z.object({
  server_now: z.string(),
  today: z.string(),
  timezone: z.string(),
  cooldown_until: z.string().nullable(),
  cooldown_reason: z.string().nullable(),
  active_attempt: z.object({ id: z.string(), challenge_id: z.string(), schedule_date: z.string(), slot: z.number(), current_round: z.number(), round_count: z.number() }).nullable(),
  active_continent_attempt: z.object({ id: z.string(), continent: z.string(), current_round: z.number(), round_count: z.number() }).nullable().optional(),
  today_slots: z.array(slotSchema),
  next: slotSchema.nullable(),
  recovery_days: z.number(),
  is_guest: z.boolean().catch(false),
  signin_prompt_due: z.boolean().catch(false),
  budgets: z.object({ world: z.number(), continent_divisor: z.number().optional(), continents: z.record(z.string(), z.number()) }).nullable().catch(null),
  puzzle_no: z.number().nullable().optional(),
  due: dueSchema.nullable().optional().catch(null),
});
export type HomeData = z.infer<typeof homeSchema>;

export const calendarSchema = z.object({
  today: z.string(),
  recovery_days: z.number(),
  days: z.array(z.object({ date: z.string(), challenge_count: z.number(), puzzle_no: z.number().nullable().optional(), mode: z.string().nullable().optional(), continent: z.string().nullable().optional(), attempts: z.array(z.object({ slot: z.number(), status: z.enum(['in_progress', 'won', 'lost']), score: z.number().nullable() })) })),
});
export type CalendarData = z.infer<typeof calendarSchema>;

export const daySchema = z.object({
  date: z.string(),
  today: z.string(),
  published: z.boolean(),
  puzzle_no: z.number().nullable().optional(),
  due: dueSchema.nullable().optional().catch(null),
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
  rows: z.array(
    z.object({ rank: z.number(), display_name: z.string(), player_id: z.string(), country: z.string().nullable(), avatar: z.string().nullable().catch(null), wins: z.number(), accuracy: z.number(), played: z.number(), is_me: z.boolean() }),
  ),
  me: z.object({ rank: z.number(), wins: z.number(), accuracy: z.number(), played: z.number() }).nullable(),
  /** Hidden until min_players have played that day (weekly: that week). */
  locked: z.boolean().optional().catch(false),
  players: z.number().optional(),
  min_players: z.number().optional(),
});
export type LeaderboardData = z.infer<typeof leaderboardSchema>;

export const statsSchema = z.object({
  played: z.number(),
  won: z.number(),
  lost: z.number(),
  best_score: z.number().nullable(),
  best_accuracy: z.number().nullable().optional(),
  average_score: z.number().nullable(),
  streak: z.number(),
  freeze_available: z.boolean().optional(),
  perfect_games: z.number(),
  continent_played: z.number().optional(),
});

export const rarities = ['common', 'rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof rarities)[number];
export const achievementSchema = z.object({
  id: z.string(),
  category: z.string(),
  rarity: z.enum(rarities).catch('common'),
  target: z.number(),
  xp: z.number().catch(0),
  progress: z.number(),
  unlocked_at: z.string().nullable(),
  seen: z.boolean(),
});
export type Achievement = z.infer<typeof achievementSchema>;
export const achievementsSchema = z.object({ featured: z.string().nullable(), items: z.array(achievementSchema) });
export type AchievementsData = z.infer<typeof achievementsSchema>;

const regionStatSchema = z.object({ continent: z.string(), played: z.number(), won: z.number(), best_score: z.number().nullable(), perfect: z.number() });
export const historyItemSchema = z.object({
  attempt_id: z.string().optional(),
  kind: z.string(),
  mode: z.enum(['world', 'continent']),
  continent: z.string().nullable(),
  schedule_date: z.string().nullable(),
  slot: z.number().nullable(),
  status: z.enum(['in_progress', 'won', 'lost']),
  score: z.number().nullable(),
  starting_points: z.number(),
  finished_at: z.string().nullable(),
  retired: z.boolean().optional(),
  practice: z.boolean().optional(),
});
export const historyPageSchema = z.object({ total: z.number(), items: z.array(historyItemSchema) });
export type HistoryPage = z.infer<typeof historyPageSchema>;
export const profileSchema = z.object({
  played: z.number(),
  won: z.number(),
  world_played: z.number(),
  world_won: z.number(),
  continent_played: z.number(),
  continent_won: z.number(),
  streak: z.number(),
  accuracy: z.number().nullable().optional(),
  regions: z.array(regionStatSchema),
  history: z.array(historyItemSchema),
});
export type ProfileData = z.infer<typeof profileSchema>;
export const publicProfileSchema = profileSchema.extend({
  display_name: z.string(),
  country: z.string().nullable(),
  avatar: z.string().nullable().catch(null),
  is_me: z.boolean(),
  featured: z.string().nullable(),
  badges: z.array(z.object({ id: z.string(), rarity: z.enum(rarities).catch('common'), unlocked_at: z.string() })),
});
export type PublicProfile = z.infer<typeof publicProfileSchema>;

export const reportSchema = z.object({
  id: z.number(),
  status: z.string(),
  created_at: z.string(),
  reviewed_at: z.string().nullable(),
  question_id: z.string(),
  version: z.number().nullable(),
  statement: z.string().nullable(),
  question_status: z.string(),
  round_no: z.number(),
  challenge_id: z.string(),
  suggested_country_ids: ids,
  explanation: z.string(),
  supporting_source_url: z.string().nullable(),
  admin_notes: z.string().nullable(),
  reporter: z.string(),
  reporter_is_guest: z.boolean(),
  can_message: z.boolean().optional(),
  admin_message: z.string().nullable().optional(),
  messaged_at: z.string().nullable().optional(),
});
export type QuestionReport = z.infer<typeof reportSchema>;
export const feedbackSchema = z
  .object({
    id: z.number(),
    kind: z.string(),
    category: z.string().catch('other'),
    message: z.string(),
    contact: z.string().nullable(),
    context: z.record(z.string(), z.unknown()).catch({}),
    created_at: z.string(),
    display_name: z.string().catch('—'),
    delivery_status: z.string().catch('pending'),
    delivery_attempts: z.number().catch(0),
    delivered_at: z.string().nullable().catch(null),
    next_attempt_at: z.string().nullable().catch(null),
    last_error: z.string().nullable().catch(null),
    review_status: z.string().catch('new'),
    admin_note: z.string().nullable().catch(null),
  })
  .passthrough();
export type FeedbackRow = z.infer<typeof feedbackSchema>;
export type ReportStatus = 'pending_review' | 'accepted' | 'rejected' | 'needs_investigation';

export const sharePublicSchema = z.object({
  share_id: z.string().nullable(),
  challenge_id: z.string(),
  kind: z.string(),
  mode: z.string(),
  continent: z.string().nullable(),
  schedule_date: z.string().nullable(),
  slot: z.number().nullable(),
  last_slot: z.number(),
  puzzle_no: z.number().nullable(),
  round_count: z.number(),
  initial_count: z.number(),
  sharer: z
    .object({ name: z.string().nullable(), status: z.string(), score: z.number(), starting_points: z.number(), rounds_played: z.number(), strip: z.array(z.number()) })
    .nullable(),
});
export type SharePublic = z.infer<typeof sharePublicSchema>;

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
  home: async () => {
    // A day nobody scheduled picks its own puzzle the first time anyone opens Home that day.
    await supabase.rpc('ensure_today').then(
      () => undefined,
      () => undefined,
    );
    return rpc('get_home', {}, homeSchema);
  },
  calendar: (from: string, to: string) => rpc('get_calendar', { p_from: from, p_to: to }, calendarSchema),
  day: (date: string) => rpc('get_day', { p_date: date }, daySchema),
  startAttempt: (challengeId: string) => rpc('start_attempt', { p_challenge_id: challengeId }, attemptSchema),
  dismissSigninPrompt: () => rpc('dismiss_signin_prompt', {}, z.unknown()),
  createGuestClaim: () => rpc('create_guest_claim', {}, z.string().regex(/^[0-9a-f]{64}$/)),
  claimGuestProgress: (token: string) => rpc('claim_guest_progress', { p_token: token }, z.object({ moved: z.number() }).passthrough()),
  submitReport: (attemptId: string, roundNo: number, countryIds: string[], explanation: string, sourceUrl: string | null) =>
    rpc('submit_question_report', { p_attempt_id: attemptId, p_round_no: roundNo, p_country_ids: countryIds, p_explanation: explanation, p_source_url: sourceUrl }, z.object({ id: z.number(), status: z.string() })),
  submitFeedback: (kind: 'feedback' | 'contact', message: string, contact: string | null) => rpc('submit_feedback', { p_kind: kind, p_message: message, p_contact: contact }, z.unknown()),
  adminReports: (status: string | null) => rpc('admin_list_question_reports', { p_status: status }, z.array(reportSchema)),
  adminUpdateReport: (id: number, status: ReportStatus, notes: string) => rpc('admin_update_question_report', { p_id: id, p_status: status, p_notes: notes }, z.unknown()),
  adminMessageReporter: (id: number, message: string) => rpc('admin_message_reporter', { p_id: id, p_message: message }, z.unknown()),
  adminInboxCounts: () => rpc('admin_inbox_counts', {}, z.object({ reports: z.number(), feedback: z.number() })),
  adminFeedback: () => rpc('admin_list_feedback', {}, z.array(feedbackSchema)),
  attempt: (id: string) => rpc('get_attempt', { p_attempt_id: id }, attemptSchema),
  submitRound: (attemptId: string, roundNo: number, selected: string[], requestId: string) =>
    rpc('submit_round', { p_attempt_id: attemptId, p_round_no: roundNo, p_selected: selected, p_request_id: requestId }, submitSchema),
  /** Today's puzzle for a visitor without a session yet (number and continent only). */
  publicToday: (date: string) =>
    rpc('public_today', { p_date: date }, z.object({ date: z.string(), puzzle_no: z.number().nullable(), due: z.object({ mode: z.string(), continent: z.string().nullable(), mystery: z.boolean().nullable().optional() }) })),
  /** Which boards have 20 players: today (daily) and this week (weekly). */
  leaderboardOpen: (date: string) => rpc('leaderboard_open', { p_date: date }, z.object({ daily: z.boolean(), weekly: z.boolean() })),
  leaderboard: (kind: 'daily' | 'weekly', date: string) => rpc('get_leaderboard', { p_kind: kind, p_date: date }, leaderboardSchema),
  myStats: () => rpc('get_my_stats', {}, statsSchema),
  challengePublic: (id: string) =>
    rpc('get_challenge_public', { p_id: id }, z.object({ challenge_id: z.string(), schedule_date: z.string(), slot: z.number(), mode: z.string(), continent: z.string().nullable(), round_count: z.number(), initial_count: z.number() }).nullable()),
  shareAttempt: (attemptId: string) =>
    rpc('share_attempt', { p_attempt_id: attemptId }, z.object({ share_id: z.string(), puzzle_no: z.number().nullable(), last_slot: z.number(), streak: z.number(), beat_pct: z.number().nullable().optional(), round_pct: z.record(z.string(), z.number()).nullable().optional() })),
  sharePublic: (id: string) => rpc('get_share_public', { p_id: id }, z.union([z.object({ retired: z.literal(true) }), sharePublicSchema]).nullable()),
  startLink: (id: string) => rpc('start_link_attempt', { p_id: id }, attemptSchema),
  achievements: () => rpc('get_my_achievements', {}, achievementsSchema),
  markAchievementsSeen: (ids: string[]) => rpc('mark_achievements_seen', { p_ids: ids }, z.number()),
  setFeaturedAchievement: (id: string | null) => rpc('set_featured_achievement', { p_id: id }, z.string().nullable()),
  setCountry: (code: string | null, auto = false) => rpc('set_my_country', { p_country: code, p_auto: auto }, z.string().nullable()),
  publicProfile: (id: string) => rpc('get_public_profile', { p_player_id: id }, publicProfileSchema),
  profile: () => rpc('get_my_profile', { p_limit: 1 }, profileSchema),
  myHistory: (offset: number, limit = 10) => rpc('get_my_history', { p_offset: offset, p_limit: limit }, historyPageSchema),
  setAvatar: (id: string) => rpc('set_my_avatar', { p_avatar: id }, z.string()),
  updateProfile: (displayName: string, language: string, timezone: string) =>
    rpc('update_profile', { p_display_name: displayName, p_language: language, p_timezone: timezone }, z.object({ display_name: z.string(), language: z.string(), timezone: z.string() }).passthrough()),
};
