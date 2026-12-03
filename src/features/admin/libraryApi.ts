import { adminRpc } from './adminApi';
import type { ContinentGroup } from '@/lib/engine/types';

/** Question library v2: batches, the 16 checks and the lifecycle (see docs/QUESTION_LIBRARY.md). */

export type LibraryStatus =
  | 'discovered'
  | 'researching'
  | 'needs_evidence'
  | 'needs_clarification'
  | 'verification_failed'
  | 'duplicate'
  | 'ready'
  | 'published'
  | 'discarded'
  | 'suspended'
  | 'archived'
  | 'rejected'
  | 'draft';

/** Statuses the admin can move questions to in bulk. */
export type BulkTarget = 'published' | 'suspended' | 'archived' | 'rejected' | 'researching';
export const BULK_TARGETS: { value: BulkTarget; label: string; from: LibraryStatus[]; needsReason: boolean; help: string }[] = [
  { value: 'suspended', label: 'Unpublish (Suspended)', from: ['published'], needsReason: true, help: 'Leaves new challenges straight away. You can restore it later.' },
  { value: 'archived', label: 'Archive', from: ['published', 'suspended'], needsReason: true, help: 'Removed from play and kept as history.' },
  { value: 'published', label: 'Restore to play (Published)', from: ['suspended', 'archived'], needsReason: false, help: 'Only questions that were live before and still pass every check.' },
  { value: 'rejected', label: 'Reject', from: ['discovered', 'researching', 'needs_evidence', 'needs_clarification', 'verification_failed', 'duplicate', 'ready', 'discarded', 'draft'], needsReason: true, help: 'Never-published questions only. They leave their batch.' },
  { value: 'researching', label: 'Send back for checking', from: ['rejected', 'discarded', 'duplicate', 'verification_failed', 'needs_evidence', 'needs_clarification', 'draft'], needsReason: false, help: 'Runs the checks again; questions that pass become Verified.' },
];

export const LIBRARY_STATUS_LABEL: Record<LibraryStatus, string> = {
  discovered: 'Discovered',
  researching: 'Researching',
  needs_evidence: 'Needs evidence',
  needs_clarification: 'Needs clarification',
  verification_failed: 'Verification failed',
  duplicate: 'Duplicate',
  ready: 'Verified (not live yet)',
  published: 'Published',
  discarded: 'Discarded',
  suspended: 'Suspended',
  archived: 'Archived',
  rejected: 'Rejected',
  draft: 'Draft',
};
export const libraryStatusTone = (s: string): 'good' | 'bad' | 'warn' | 'accent' | 'neutral' =>
  s === 'published'
    ? 'good'
    : s === 'ready'
      ? 'accent'
      : ['verification_failed', 'duplicate', 'discarded', 'rejected'].includes(s)
        ? 'bad'
        : ['suspended', 'archived'].includes(s)
          ? 'neutral'
          : 'warn';

export const CHECK_LABEL: Record<string, string> = {
  category_valid: 'Category is valid',
  structure_valid: 'Question structure is valid',
  wording_clear: 'Wording is clear and unambiguous',
  answer_set_complete: 'Answer set is complete',
  country_mapping: 'Every country maps to the registry',
  evidence_reliable: 'Evidence comes from reliable sources',
  provenance_valid: 'Every country is backed by a checked source',
  no_contradictions: 'No unresolved contradictions',
  not_duplicate: 'Not a duplicate',
  freshness_valid: 'Data is current',
  playable_compatible: 'Works with playable countries',
  engine_compatible: 'Works with the challenge engine',
  difficulty_valid: 'Difficulty 1 to 4',
  elimination_impact: 'Eliminates a useful number of countries',
  mode_eligibility: 'Eligible for at least one mode',
  final_round_fit: 'Final-round flags are allowed',
};

export const DIFFICULTY_LABEL: Record<number, string> = { 1: 'Easy', 2: 'Medium', 3: 'Hard', 4: 'Expert' };

export type BatchStatus = 'researching' | 'ready_for_review' | 'published' | 'cancelled' | 'failed';
export const BATCH_STATUS_LABEL: Record<BatchStatus, string> = {
  researching: 'Researching',
  ready_for_review: 'Ready for review',
  published: 'Published',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

export interface LedgerRow {
  category: string;
  name: string;
  color: string | null;
  sort_order: number;
  target: number;
  discovered: number;
  in_research: number;
  verified: number;
  rejected: number;
  discarded: number;
  published: number;
  active: number;
  suspended: number;
  remaining: number;
}

export interface Batch {
  id: string;
  batch_no: number;
  kind: 'initial' | 'future';
  part: number | null;
  status: BatchStatus;
  target_count: number;
  category_targets: Record<string, number>;
  created_at: string;
  last_activity_at: string;
  completed_at: string | null;
  approved_at: string | null;
  published_at: string | null;
  published_count: number;
  cancelled_at: string | null;
  cancel_reason: string | null;
  errors: unknown[];
  ledger: LedgerRow[];
  complete: boolean;
  created_by_email: string | null;
  approved_by_email: string | null;
  events: { action: string; at: string; details: Record<string, unknown> }[];
  settings?: BatchSettings;
}

/** Settings chosen when a batch is started (see admin_start_batch_v2). */
export interface BatchSettings {
  count: number;
  /** Category id → weight (percent or any relative number). */
  categories: Record<string, number>;
  /** Difficulty "1".."4" → weight. */
  difficulty?: Record<string, number>;
  final_round_pct?: number;
  notes?: string;
}

export interface GlossaryEntry {
  term: string;
  meaning: string;
}

export interface LibraryOverview {
  published: number;
  initial_published: boolean;
  initial_progress: { verified: number; target: number };
  batches: number;
  current_batch: Omit<Batch, 'ledger' | 'complete' | 'events' | 'created_by_email' | 'approved_by_email'> | null;
  by_category: { category: string; name: string; color: string | null; share: number; active: number; originally_published: number; removed: number; rejected_or_discarded: number }[] | null;
  by_difficulty: Record<string, number>;
  by_mode: { world: number; continents: Partial<Record<ContinentGroup, number>> };
  final_pools: {
    world: number;
    continents: Partial<Record<ContinentGroup, number>>;
    targets: { world_min: number; world_max: number; continent_min: number; continent_max: number };
  };
  verification_failures: number;
  discarded: number;
  suspended: number;
  recent_publications: { id: string; batch_no: number; kind: string; part: number | null; published_at: string; count: number }[];
}

export interface LibraryListRow {
  id: string;
  statement: string;
  category_id: string;
  difficulty: number;
  status: LibraryStatus;
  matching_count: number;
  world_eligible: boolean;
  eligible_continents: ContinentGroup[];
  final_world: boolean;
  final_continents: ContinentGroup[];
  checks_passed: boolean;
  batch_id: string | null;
  batch_no: number | null;
  batch_kind: 'initial' | 'future' | null;
  batch_part: number | null;
  batch_status: BatchStatus | null;
  first_published_at: string | null;
  updated_at: string;
  revision: number;
  glossary?: GlossaryEntry[];
  removed_reason?: string | null;
}

export interface LibraryFilters {
  search?: string;
  category?: string;
  status?: string;
  difficulty?: string;
  batch?: string;
  mode?: string;
  final?: boolean;
  /** 'yes': has at least one explained word; 'no': has none. */
  explained?: string;
}

export interface LibraryEvidence {
  id: number;
  source_name: string;
  source_url: string;
  source_type: string;
  excerpt: string;
  country_ids: string[];
  stance: 'supports' | 'contradicts' | 'context' | 'excludes' | 'lists_all';
  role: string;
  check_result: 'not_checked' | 'found' | 'not_found' | 'unreachable' | string;
  checked_at: string | null;
  notes: string;
  deleted_at: string | null;
  accessed_on: string;
}

export interface LibraryQuestion {
  id: string;
  statement: string;
  category_id: string;
  difficulty: number;
  status: LibraryStatus;
  revision: number;
  current_version: number;
  explicit_country_ids: string[];
  uncertain_country_ids: string[];
  definition: string;
  inclusion_criteria: string;
  exclusion_criteria: string;
  explanation: string;
  data_reference_year: number | null;
  world_eligible: boolean;
  eligible_continents: ContinentGroup[];
  final_world: boolean;
  final_continents: ContinentGroup[];
  first_published_at: string | null;
  removed_reason: string | null;
  removed_at: string | null;
  topic_key: string | null;
  glossary?: GlossaryEntry[];
  duplicate_of: string | null;
  replaces_question_id: string | null;
  research: Record<string, unknown> | null;
  batch: Omit<Batch, 'ledger' | 'complete' | 'events' | 'created_by_email' | 'approved_by_email'> | null;
  evidence: LibraryEvidence[];
  checks: { code: string; passed: boolean; detail: string; revision: number; checked_at: string }[];
  versions: { version: number; statement: string; published_at: string; matching: string[] }[];
  events: { action: string; at: string; details: Record<string, unknown>; actor: string | null }[];
}

export interface LibraryEdit {
  statement?: string;
  definition?: string;
  inclusion_criteria?: string;
  exclusion_criteria?: string;
  explanation?: string;
  difficulty?: number;
  category_id?: string;
  explicit_country_ids?: string[];
  final_world?: boolean;
  final_continents?: ContinentGroup[];
}

export interface CheckRun {
  passed: boolean;
  status: string;
  revision: number;
  checks: Record<string, { passed: boolean; detail: string }>;
}

export const libraryApi = {
  overview: () => adminRpc<LibraryOverview>('admin_library_overview'),
  batches: () => adminRpc<Batch[]>('admin_list_batches'),
  questions: (filters: LibraryFilters, limit: number, offset: number) =>
    adminRpc<{ total: number; rows: LibraryListRow[] }>('admin_library_questions', { p_filters: filters, p_limit: limit, p_offset: offset }),
  question: (id: string) => adminRpc<LibraryQuestion>('admin_library_question', { p_id: id }),
  startBatchWithSettings: (requestKey: string, settings: BatchSettings) =>
    adminRpc<{ id: string; batch_no: number; created: boolean; targets: Record<string, number> }>('admin_start_batch_v2', {
      p_request_key: requestKey,
      p_settings: settings,
    }),
  bulkSuspend: (ids: string[], reason: string) => adminRpc<{ done: number; errors: { id: string; error: string }[] }>('admin_bulk_suspend', { p_ids: ids, p_reason: reason }),
  bulkRestore: (ids: string[]) => adminRpc<{ done: number; errors: { id: string; error: string }[] }>('admin_bulk_restore', { p_ids: ids }),
  /** Every question matching the filters (up to 2,000), for "select all". */
  questionIds: (filters: LibraryFilters) => adminRpc<{ id: string; status: LibraryStatus }[]>('admin_library_question_ids', { p_filters: filters }),
  bulkSetStatus: (ids: string[], target: BulkTarget, reason: string) =>
    adminRpc<{ done: number; errors: { id: string; error: string }[] }>('admin_bulk_set_status', { p_ids: ids, p_target: target, p_reason: reason }),
  /** Permanently removes questions from the database. Cannot be undone. */
  deleteQuestions: (ids: string[]) => adminRpc<{ done: number; errors: { id: string; error: string }[] }>('admin_delete_questions', { p_ids: ids }),
  setGlossary: (id: string, glossary: GlossaryEntry[]) => adminRpc<GlossaryEntry[]>('admin_set_question_glossary', { p_id: id, p_glossary: glossary }),
  startBatch: (requestKey: string) => adminRpc<{ id: string; batch_no: number; created: boolean }>('admin_start_batch', { p_request_key: requestKey }),
  cancelBatch: (id: string, reason: string) => adminRpc('admin_cancel_batch', { p_batch: id, p_reason: reason }),
  resumeBatch: (id: string) => adminRpc('admin_resume_batch', { p_batch: id }),
  approvePublishBatch: (id: string) => adminRpc<{ published: number }>('admin_approve_publish_batch', { p_batch: id }),
  publishBatchNow: (id: string) => adminRpc<{ published: number; left_out: number }>('admin_publish_batch_now', { p_batch: id }),
  discard: (id: string, reason: string) => adminRpc('admin_discard_question', { p_id: id, p_reason: reason }),
  suspend: (id: string, reason: string, archive = false) => adminRpc('admin_suspend_question', { p_id: id, p_reason: reason, p_archive: archive }),
  restore: (id: string) => adminRpc<CheckRun>('admin_restore_question', { p_id: id }),
  edit: (id: string, data: LibraryEdit) => adminRpc<CheckRun>('admin_edit_library_question', { p_id: id, p_data: data }),
  republish: (id: string) => adminRpc<string>('admin_republish_question', { p_id: id }),
  recheck: (id: string) => adminRpc<CheckRun>('admin_recheck_question', { p_id: id }),
  verifySources: (id: string) => adminRpc<{ sources: { evidence: number; url: string; result: string; missing: string[] }[] } & CheckRun>('admin_verify_question_sources', { p_id: id }),
};

/** Plain-English text for the library's database error codes. */
export const LIBRARY_ERROR_TEXT: Record<string, string> = {
  initial_library_not_published: 'The first 600 questions must be published before a new batch can start.',
  batch_already_active: 'A batch is already in progress. Publish or cancel it first.',
  category_policy_invalid: 'The category targets no longer add up to 100. Check Settings.',
  batch_not_ready: 'This batch is not complete yet: every category must reach its target first.',
  batch_already_published: 'This batch is already published.',
  initial_library_publishes_automatically: 'The first 600 publish automatically once every part is complete.',
  initial_library_cannot_be_cancelled: 'The first 600 cannot be cancelled.',
  batch_not_active: 'This batch is not in progress.',
  batch_not_resumable: 'Only a cancelled or failed batch can be resumed.',
  published_use_suspend: 'Published questions cannot be discarded. Suspend or archive them instead.',
  not_published: 'Only published questions can be suspended or archived.',
  reason_required: 'Please give a reason.',
  checks_not_passed: 'Not every check passes, so this cannot go live. Open the checks below to see why.',
  never_published: 'This question was never published, so it cannot be restored.',
  not_removed: 'This question is not suspended or archived.',
  publish_with_batch: 'This question has not been published yet. It goes live with its batch.',
  read_only: 'Discarded and archived questions cannot be edited.',
  difficulty_invalid: 'Difficulty must be between 1 and 4.',
  category_invalid: 'Choose one of the 16 library categories.',
  country_unknown: 'One of the country codes is not in the registry.',
  batch_size_invalid: 'A batch must have between 10 and 400 questions.',
  too_many: 'Select at most 2,000 questions at a time.',
  used_in_challenges: 'It was used in a challenge, so it cannot be deleted. Unpublish it instead.',
  status_not_allowed: 'Questions cannot be moved to that status.',
};
