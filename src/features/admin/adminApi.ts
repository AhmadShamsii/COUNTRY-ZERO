import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { rpc } from '@/services/api';
import type { EngineQuestion } from '@/lib/engine/types';

/** Admin calls. The database enforces admin rights on every function and table (RLS + require_admin()). */
const any = z.any();
export const adminRpc = <T = unknown>(fn: string, args: Record<string, unknown> = {}) => rpc(fn, args, any) as Promise<T>;

export async function select<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as T;
}

export const QUESTION_STATUSES = [
  'draft',
  'ai_discovered',
  'pending_review',
  'needs_investigation',
  'manually_verified',
  'automatically_verified',
  'published',
  'rejected',
  'archived',
] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/** Lifecycle names shown to admins (database values stay backward compatible). */
export const STATUS_LABEL: Record<QuestionStatus, string> = {
  draft: 'Draft',
  ai_discovered: 'AI discovered',
  pending_review: 'Ready for review',
  needs_investigation: 'Needs investigation',
  manually_verified: 'Evidence verified',
  automatically_verified: 'Dataset verified',
  published: 'Published',
  rejected: 'Rejected',
  archived: 'Archived',
};
export const STATUS_HELP: Record<QuestionStatus, string> = {
  draft: 'Being created or edited.',
  ai_discovered: 'Suggested by discovery. Nothing about it is verified.',
  pending_review: 'Waiting for an administrator to check and approve it.',
  needs_investigation: 'Wording or evidence needs more work.',
  manually_verified: 'Verification requirements met. Waiting for an admin to approve and publish.',
  automatically_verified: 'Computed from a cited dataset (seed questions). Still needs an admin to publish.',
  published: 'Approved and eligible for new challenges.',
  rejected: 'Reviewed and rejected.',
  archived: 'Kept for history; never used.',
};
export const statusTone = (s: string) =>
  (s === 'published' ? 'good' : s === 'rejected' || s === 'archived' ? 'bad' : s.endsWith('verified') ? 'accent' : 'warn') as 'good' | 'bad' | 'accent' | 'warn';

export type Completeness = 'unchecked' | 'partial' | 'complete';
export type TemporalScope = 'current' | 'as_of_date' | 'period' | 'ever';

type Glossary = { term: string; meaning: string }[];

export interface LibraryRow {
  glossary?: Glossary;
  id: string;
  statement: string;
  status: QuestionStatus;
  category_id: string | null;
  group_id: string | null;
  difficulty: number;
  answer_type: 'explicit_country_set' | 'attribute_rule';
  source_name: string;
  source_organization: string;
  origin: string;
  completeness_status: Completeness;
  verification_level: string | null;
  is_fixture: boolean;
  created_at: string;
  updated_at: string;
  verified_at: string | null;
  approved_at: string | null;
  published_at: string | null;
  evidence_count: number;
  uncertain_count: number;
  country_ids: string[];
  stage?: Stage;
  reference_period?: string;
  freshness_class?: string;
  freshness_status?: FreshnessStatus;
  freshness_note?: string;
  last_reviewed_at?: string | null;
  next_review_at?: string | null;
}

/** Workflow stages (derived in the database by question_stage). */
export type Stage =
  | 'discovered'
  | 'research_in_progress'
  | 'needs_evidence'
  | 'needs_clarification'
  | 'verification_failed'
  | 'ready_for_review'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'archived'
  | 'draft';
export const STAGE_LABEL: Record<Stage, string> = {
  discovered: 'Discovered',
  research_in_progress: 'Research in progress',
  needs_evidence: 'Needs evidence',
  needs_clarification: 'Needs clarification',
  verification_failed: 'Verification failed',
  ready_for_review: 'Ready for review',
  approved: 'Approved',
  published: 'Published',
  rejected: 'Rejected',
  archived: 'Archived',
  draft: 'Draft',
};
export type FreshnessStatus = 'current' | 'review_due' | 'outdated';
export const FRESHNESS_LABEL: Record<FreshnessStatus, string> = { current: 'Up to date', review_due: 'Review due', outdated: 'Outdated (out of play)' };
export type BulkAction = 'approve' | 'republish' | 'reject' | 'archive';
export interface AuditReport {
  refreshed: { changed: number };
  freshness: Record<string, number>;
  attention: { id: string; statement: string; status: string; freshness_status: FreshnessStatus; note: string; reference_period: string; next_review_at: string | null }[];
  duplicates: { a: string; a_statement: string; b: string; b_statement: string }[];
  unavailable_sources: { id?: string; name: string; note?: string; question_id?: string; url?: string }[];
}

export interface Evidence {
  id: number;
  question_id: string;
  source_name: string;
  source_url: string;
  source_type: string;
  source_published: string | null;
  source_updated: string | null;
  accessed_on: string;
  excerpt: string;
  country_ids: string[];
  stance: 'supports' | 'contradicts' | 'context';
  notes: string;
  created_at: string;
}
export const SOURCE_TYPES = ['international_organization', 'government', 'dataset', 'company', 'sports_body', 'event_archive', 'academic', 'reference', 'news', 'other'] as const;

export interface CategoryGroup {
  id: string;
  name: string;
  names: Record<string, string>;
  description: string;
  sort_order: number;
  enabled: boolean;
}
export interface Category {
  id: string;
  name: string;
  names: Record<string, string>;
  group_id: string | null;
  description: string;
  enabled: boolean;
  sort_order: number;
}
export interface Topic {
  id: string;
  title: string;
  group_id: string | null;
  notes: string;
  status: 'idea' | 'researching' | 'candidate_created' | 'parked' | 'rejected';
  origin: 'seed' | 'manual' | 'ai';
  created_at: string;
  updated_at: string;
}

export interface QuestionRow {
  id: string;
  /** Words underlined for players, each with a tap explanation. */
  glossary?: { term: string; meaning: string }[];
  seed_key: string | null;
  status: QuestionStatus;
  verification_level: string | null;
  statement: string;
  statement_i18n: Record<string, string>;
  category_id: string | null;
  difficulty: number;
  answer_type: 'explicit_country_set' | 'attribute_rule';
  rule: { attribute: string; operator: string; value?: number | string | null; value2?: number | null } | null;
  explicit_country_ids: string[];
  definition: string;
  explanation: string;
  explanation_i18n: Record<string, string>;
  source_name: string;
  source_organization: string;
  source_url: string;
  source_dataset: string;
  reference_period: string;
  retrieval_date: string | null;
  verification_notes: string;
  family: string;
  leakage_risk: 'low' | 'medium' | 'high';
  source_quality: number;
  is_historical: boolean;
  is_disputed: boolean;
  answer_complete: boolean;
  is_fixture: boolean;
  current_version: number;
  updated_at: string;
  completeness_status: Completeness;
  uncertain_country_ids: string[];
  inclusion_criteria: string;
  exclusion_criteria: string;
  temporal_scope: TemporalScope;
  interest: number | null;
  origin: string;
  topic_id: string | null;
  verification_method: string;
  ai_payload: Record<string, unknown> | null;
  verified_at: string | null;
  approved_at: string | null;
  created_at: string;
}

export const adminApi = {
  dashboard: () => adminRpc<Record<string, unknown>>('admin_dashboard'),
  liveStats: (from: string, to: string, tz: string) => adminRpc<LiveStats>('admin_live_stats', { p_from: from, p_to: to, p_tz: tz }),
  upcomingDays: (today: string) => adminRpc<UpcomingDays>('admin_upcoming_days', { p_today: today }),
  announcements: () => adminRpc<{ id: number; message: string; link: string | null; created_at: string }[]>('admin_announcements'),
  announce: (message: string, link: string | null) => adminRpc<{ id: number }>('admin_announce', { p_message: message, p_link: link }),
  atlasStats: (from: string, to: string, tz: string) => adminRpc<AtlasStats>('admin_atlas_stats', { p_from: from, p_to: to, p_tz: tz }),
  playerAtlas: (userId: string) => adminRpc<PlayerAtlas>('admin_player_atlas', { p_user: userId }),
  retention: (from: string, to: string, tz: string) => adminRpc<Retention>('admin_retention', { p_from: from, p_to: to, p_tz: tz }),
  growthReport: (from: string, to: string, tz: string) => adminRpc<GrowthReport>('admin_growth_report', { p_from: from, p_to: to, p_tz: tz }),
  recentPlayers: (from: string, to: string, tz: string, kind: 'all' | 'registered' | 'guest', offset: number, limit: number) =>
    adminRpc<RecentPlayersPage>('admin_recent_players', { p_from: from, p_to: to, p_tz: tz, p_kind: kind, p_offset: offset, p_limit: limit }),
  dailyStats: (from: string, to: string, tz: string) => adminRpc<DailyStats>('admin_daily_stats', { p_from: from, p_to: to, p_tz: tz }),
  playerDetail: (userId: string) => adminRpc<PlayerDetail>('admin_player_detail', { p_user: userId }),
  questions: () =>
    select<QuestionRow[]>(supabase.from('questions').select('*').order('updated_at', { ascending: false }).limit(1000)),
  question: (id: string) => select<QuestionRow>(supabase.from('questions').select('*').eq('id', id).single()),
  questionEvents: (id: string) =>
    select<{ id: number; action: string; details: Record<string, unknown>; created_at: string }[]>(
      supabase.from('question_events').select('id, action, details, created_at').eq('question_id', id).order('created_at', { ascending: false }).limit(100),
    ),
  questionVersions: (id: string) =>
    select<{ id: string; version: number; statement: string; published_at: string; matching_country_ids: string[] }[]>(
      supabase.from('question_versions').select('id, version, statement, published_at, matching_country_ids').eq('question_id', id).order('version', { ascending: false }),
    ),
  categories: () => select<Category[]>(supabase.from('question_categories').select('*').order('sort_order').order('id')),
  groups: () => select<CategoryGroup[]>(supabase.from('question_category_groups').select('*').order('sort_order')),
  saveCategory: (id: string, data: Omit<Category, 'id'>) => adminRpc('admin_save_category_v2', { p_id: id, p_data: data }),
  saveGroup: (id: string, data: Omit<CategoryGroup, 'id'>) => adminRpc('admin_save_category_group', { p_id: id, p_data: data }),
  library: async () => {
    // Explained words come from the questions table, so the list needs no database change.
    const [rows, gl] = await Promise.all([
      adminRpc<LibraryRow[]>('admin_question_library'),
      select<{ id: string; glossary: Glossary }[]>(supabase.from('questions').select('id, glossary').range(0, 4999)),
    ]);
    const byId = new Map(gl.map((g) => [g.id, g.glossary]));
    return rows.map((r) => ({ ...r, glossary: byId.get(r.id) ?? [] }));
  },
  audit: () => adminRpc<AuditReport>('admin_audit_library'),
  bulkReview: (ids: string[], action: BulkAction, confirm: string) =>
    adminRpc<{ done: number; skipped: { id: string; reason: string }[] }>('admin_bulk_review', { p_ids: ids, p_action: action, p_confirm: confirm }),
  markReviewed: (id: string, nextReview: string | null, note: string | null) => adminRpc('admin_mark_reviewed', { p_id: id, p_next_review: nextReview, p_note: note }),
  evidence: (questionId: string) =>
    select<Evidence[]>(supabase.from('question_evidence').select('*').eq('question_id', questionId).is('deleted_at', null).order('created_at', { ascending: false })),
  allEvidenceSources: () =>
    select<{ source_name: string; source_url: string; source_type: string; question_id: string }[]>(
      supabase.from('question_evidence').select('source_name, source_url, source_type, question_id').is('deleted_at', null).limit(2000),
    ),
  addEvidence: (questionId: string, data: Partial<Evidence>) => adminRpc<number>('admin_add_evidence', { p_question_id: questionId, p_data: data }),
  removeEvidence: (id: number, reason?: string) => adminRpc('admin_remove_evidence', { p_id: id, p_reason: reason ?? null }),
  saveMeta: (id: string, data: Partial<QuestionRow>) => adminRpc('admin_save_question_meta', { p_id: id, p_data: data }),
  topics: () => select<Topic[]>(supabase.from('question_topics').select('*').order('created_at', { ascending: true })),
  saveTopic: (id: string | null, data: Partial<Topic>) => adminRpc<string>('admin_save_topic', { p_id: id, p_data: data }),
  createCandidate: (topicId: string | null, data: Record<string, unknown>, ai: Record<string, unknown> | null) =>
    adminRpc<string>('admin_create_candidate', { p_topic_id: topicId, p_data: data, p_ai: ai }),
  dataSources: () =>
    select<{ id: string; name: string; organization: string; url: string | null; dataset: string | null; license: string | null; retrieved_at: string | null; notes: string | null }[]>(
      supabase.from('data_sources').select('*').order('name'),
    ),
  gameConfig: () => select<{ key: string; value: unknown; is_public: boolean; description: string | null }[]>(supabase.from('game_config').select('*').order('key')),
  attributes: () =>
    select<{ id: string; label: string; value_type: string; unit: string | null; reference_period: string | null; source_id: string | null }[]>(
      supabase.from('fact_attributes').select('id, label, value_type, unit, reference_period, source_id').order('id'),
    ),
  countryFacts: (countryId: string) =>
    select<{ attribute_id: string; value_num: number | null; value_bool: boolean | null; value_list: string[] | null; value_text: string | null; source_id: string; reference_year: number | null }[]>(
      supabase.from('country_facts').select('*').eq('country_id', countryId).order('attribute_id'),
    ),
  saveQuestion: (id: string | null, data: Partial<QuestionRow>) => adminRpc<string>('admin_save_question', { p_id: id, p_data: data }),
  duplicate: (id: string) => adminRpc<string>('admin_duplicate_question', { p_id: id }),
  setStatus: (id: string, status: QuestionStatus, note?: string) => adminRpc('admin_set_question_status', { p_id: id, p_status: status, p_note: note ?? null }),
  publish: (id: string) => adminRpc('admin_publish_question', { p_id: id }),
  unpublish: (id: string) => adminRpc('admin_unpublish_question', { p_id: id }),
  validate: (id: string) => adminRpc<{ errors: string[]; readiness?: string[]; matching: string[]; unknown: string[] }>('admin_validate_question', { p_id: id }),
  previewRule: (rule: unknown) => adminRpc<{ matching: string[]; unknown: string[] }>('admin_preview_rule', { p_rule: rule }),
  generatorPool: () => adminRpc<(EngineQuestion & { usage: number })[]>('admin_generator_pool'),
  saveChallenge: (p: Record<string, unknown>) => adminRpc<{ ok: boolean; id?: string; errors?: string[] }>('admin_save_challenge', { p }),
  logGenerationFailure: (params: unknown, reasons: unknown, report: unknown) =>
    adminRpc('admin_log_generation_failure', { p_params: params, p_reasons: reasons, p_report: report }),
  challenges: () =>
    select<{ id: string; mode: string; continent: string | null; hidden_country_id: string; round_count: number; status: string; seed: string; score: number | null; created_at: string; published_at: string | null; initial_country_ids: string[]; reused_from: string | null }[]>(
      supabase.from('challenges').select('id, mode, continent, hidden_country_id, round_count, status, seed, score, created_at, published_at, initial_country_ids, reused_from').order('created_at', { ascending: false }).limit(500),
    ),
  challengeRounds: (id: string) =>
    select<{ round_no: number; active_before: string[]; eliminated_ids: string[]; question_versions: { statement: string; difficulty: number; category_id: string } }[]>(
      supabase.from('challenge_rounds').select('round_no, active_before, eliminated_ids, question_versions(statement, difficulty, category_id)').eq('challenge_id', id).order('round_no'),
    ),
  challengePlays: () => adminRpc<{ challenge_id: string; plays: number; finished: number; players: number }[]>('admin_challenge_plays'),
  scheduledSlots: () =>
    select<{ challenge_id: string; slot: number; schedule_date: string; schedule_days: { status: string } }[]>(
      supabase.from('schedule_slots').select('challenge_id, slot, schedule_date, schedule_days(status)').order('schedule_date'),
    ),
  setChallengeStatus: (id: string, status: string) => adminRpc('admin_set_challenge_status', { p_id: id, p_status: status }),
  generationRuns: () =>
    select<{ id: number; ok: boolean; params: Record<string, unknown>; failure_reasons: string[]; created_at: string }[]>(
      supabase.from('generation_runs').select('id, ok, params, failure_reasons, created_at').order('created_at', { ascending: false }).limit(50),
    ),
  scheduleDays: (from: string, to: string) =>
    select<{ schedule_date: string; status: string; notes: string; schedule_slots: { slot: number; challenge_id: string }[] }[]>(
      supabase.from('schedule_days').select('schedule_date, status, notes, schedule_slots(slot, challenge_id)').gte('schedule_date', from).lte('schedule_date', to).order('schedule_date'),
    ),
  scheduleDue: (from: string, to: string) =>
    adminRpc<
      {
        date: string;
        puzzle_no: number;
        due: { mode: 'world' | 'continent'; continent: string | null; mystery: boolean };
        scheduled: { challenge_id: string; mode: string; continent: string | null; status: string } | null;
        mismatch: boolean;
      }[]
    >('admin_schedule_due', { p_from: from, p_to: to }),
  setSchedule: (date: string, ids: string[], notes: string) => adminRpc('admin_set_schedule', { p_date: date, p_challenge_ids: ids, p_notes: notes }),
  publishSchedule: (date: string) => adminRpc('admin_publish_schedule', { p_date: date }),
  unpublishSchedule: (date: string) => adminRpc('admin_unpublish_schedule', { p_date: date }),
};
export const saveCategory = (id: string, name: string, names: Record<string, string>) => adminRpc('admin_save_category', { p_id: id, p_name: name, p_names: names });

/** admin_live_stats: players exclude admin, test and automated accounts (see migration 53). */
export interface LiveStats {
  from: string; to: string; tz: string; today: string;
  kpis: {
    visitors: number; new_visitors: number; players: number; registered_players: number; guest_players: number;
    new_players: number; new_registered: number; new_guests: number; signups: number; returning_players: number;
    games: number; finished: number; won: number; games_per_player: number | null; sessions_tracked: number;
    avg_session_sec: number | null; median_session_sec: number | null; avg_game_sec: number | null;
    shares: number; link_opens: number; tracking_since: string | null;
  };
  live: { online_players: number; online_visitors: number; active_today: number; active_7d: number; active_30d: number };
  all_time: { registered: number; players: number; registered_players: number; guest_players: number; excluded: Record<string, number>; automated_events: number };
  daily: { day: string; visitors: number; active_players: number; new_registered: number; new_guests: number; signups: number; games: number; avg_session_sec: number | null }[];
  games_per_player: { bucket: string; players: number }[];
  session_lengths: { bucket: string; sessions: number }[];
  sources: { source: string; visitors: number; players: number; games: number }[];
  campaigns: { campaign: string; visitors: number }[];
  modes: { mode: string; games: number; players: number; won: number; finished: number }[];
  countries: { country: string; players: number }[];
}

/** admin_recent_players: one page of the Recent players list (paged on the server, migration 091). */
export interface RecentPlayer {
  user_id: string; kind: 'registered' | 'guest'; display_name: string; country: string | null; avatar: string | null;
  joined_at: string; games: number; won: number; source: string | null; last_active: string | null; online: boolean;
}
export interface RecentPlayersPage { total: number; rows: RecentPlayer[] }

/** One row of admin_retention: players whose first game was in the range, and whether they came back. */
export interface RetentionRow {
  n: number; won: number; lost: number;
  /** Unfinished for over a day; first games started in the last day that are still open count as playing (migration 095). */
  quit: number; playing?: number;
  /** Players whose D1 window has closed (first game before yesterday) and how many played again the next day. */
  d1_n: number; d1: number;
  /** Players whose 7-day window has closed (first game 8+ days ago) and how many played again within 7 days. */
  d7_n: number; d7: number;
}
export interface Retention {
  total: RetentionRow | null;
  registered_return: { registered: number; registered_d7: number; guests: number; guests_d7: number };
  by_source: (RetentionRow & { src: string })[];
  shares: { method: string; shares: number }[];
}

/** admin_growth_report (migration 101): one period compared with the period of the same length before it. */
export interface GrowthSummary {
  players_per_day: number; players: number; games: number; new_players: number;
  first_won: number; first_done: number; d1_n: number; d1: number; shares: number;
}
export interface GrowthReport {
  from: string; to: string; prev_from: string; prev_to: string;
  summary: { cur: GrowthSummary; prev: GrowthSummary };
  sources: { src: string; cur: number; prev: number }[];
  hardest: { question_id: string; statement: string; reached: number; lost_here: number }[];
  reports: { question_id: string; statement: string | null; n: number; latest: string }[];
}
/** admin_atlas_stats: "Learn about countries" use in a date range (migration 097). */
export interface AtlasStats {
  visitors: number; players: number; visits: number; total_sec: number; avg_visit_sec: number | null; median_visit_sec: number | null;
  avg_visitor_sec: number | null; returning: number; places_opened: number; explorers: number; avg_places: number | null; cartographers: number;
  visit_lengths: { bucket: string; visits: number }[];
  top_places: { id: string; players: number }[];
}
/** admin_player_atlas: one player's "Learn about countries" visits, time and places opened. */
export interface PlayerAtlas { visits: number; total_sec: number; avg_sec: number | null; last_visit: string | null; places: number }

export interface PlayerDetail {
  user_id: string; kind: 'registered' | 'guest' | null; excluded: string | null; joined_at: string | null;
  profile: { display_name: string; public_id: string | null; avatar: string | null; country: string | null; language: string; timezone: string; acquisition_source: string | null; created_at: string } | null;
  stats: {
    games: number; won: number; lost: number; in_progress: number; avg_score: number | null; best_score: number | null; accuracy: number | null;
    play_sec: number | null; avg_game_sec: number | null; days_played: number; first_game: string | null; last_game: string | null;
  };
  time_on_site: { sessions: number; total_sec: number; avg_sec: number | null };
  first_seen: string | null; last_seen: string | null; devices: number; source: string | null; campaign: string | null; sources: string[];
  events: Record<string, number>;
  achievements: { id: string; at: string }[];
  games: { started_at: string; kind: string; continent: string | null; date: string | null; status: string; score: number; round: number; rounds: number; correct: number; missed: number; incorrect: number; sec: number | null }[];
}

/** Reminder settings of one player: on, by email (account has an email) and/or browser notifications (devices). */
export interface PlayerReminder { on: boolean; email: boolean; push: number }
/** admin_daily_stats: the new one-puzzle-a-day format and daily reminders (Ahmad 2026-12-04). */
export interface DailyStats {
  modes: { mode: string; games: number; players: number; won: number; finished: number }[];
  days: { date: string; puzzle_no: number | null; due: { mode: string; continent: string | null; mystery?: boolean | null }; players: number; finished: number; won: number; accuracy: number | null }[];
  reminders: { on: number; email_only: number; push_only: number; both: number; browsers: number };
  players: Record<string, PlayerReminder>;
}

/** admin_upcoming_days: the next 14 days of the one-puzzle-a-day schedule. */
export interface UpcomingDays {
  days: { date: string; puzzle_no: number | null; due: { mode: string; continent: string | null; mystery?: boolean | null }; status: string | null; scheduled: boolean }[];
  scheduled_ahead: number;
  last_scheduled: string | null;
  gaps: number;
}
