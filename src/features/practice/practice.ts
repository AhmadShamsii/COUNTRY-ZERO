import { z } from 'zod';
import { glossarySchema, rpc, type AttemptView, type HistoryRound, type RoundOutcome } from '@/services/api';
import { scoreRound } from '@/lib/engine/scoring';

/**
 * "Practice this puzzle" (Ahmad 2026-12-16): replay a puzzle you already finished, as often as you like.
 * The server hands over the whole puzzle only to the player who finished it; the replay then runs in the
 * browser and is never saved, so it never counts toward stats, leaderboards, streaks, badges or the home page.
 */
const i18nMap = z.record(z.string(), z.string()).catch({});
const roundSchema = z.object({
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
  active_before: z.array(z.string()),
  eliminated: z.array(z.string()),
  glossary: glossarySchema.optional(),
});
const puzzleSchema = z.object({
  attempt_id: z.string(),
  challenge_id: z.string(),
  mode: z.enum(['world', 'continent']),
  continent: z.string().nullable(),
  schedule_date: z.string().nullable(),
  puzzle_no: z.number().nullable(),
  starting_points: z.number(),
  round_count: z.number(),
  initial_ids: z.array(z.string()),
  hidden_country_id: z.string(),
  rounds: z.array(roundSchema),
});
export type PracticePuzzle = z.infer<typeof puzzleSchema>;

export const practiceId = (attemptId: string) => `practice:${attemptId}`;
export const isPracticeId = (id: string) => id.startsWith('practice:');

interface Played {
  selected: string[];
  outcome: RoundOutcome;
}

/** The game screen's view of a practice game, in the same shape as a server attempt. */
export function practiceView(p: PracticePuzzle, played: Played[], started: string): AttemptView {
  const n = played.length;
  const lost = played.reduce((s, r) => s + r.outcome.points_lost, 0);
  const left = Math.max(0, p.starting_points - lost);
  const finalDone = n === p.round_count;
  const last = p.rounds[n - 1];
  const survivor = finalDone && last ? last.active_before.filter((id) => !played[n - 1].selected.includes(id)) : [];
  const status: AttemptView['status'] =
    left === 0 ? 'lost' : finalDone ? (survivor.length === 1 && survivor[0] === p.hidden_country_id ? 'won' : 'lost') : 'in_progress';
  const history: HistoryRound[] = played.map((r, i) => {
    const q = p.rounds[i];
    return {
      round_no: q.round_no,
      question_id: q.question_id ?? null,
      statement: q.statement,
      statement_i18n: q.statement_i18n,
      category_id: q.category_id,
      difficulty: q.difficulty,
      explanation: q.explanation,
      explanation_i18n: q.explanation_i18n,
      source_name: q.source_name,
      source_url: q.source_url,
      reference_period: q.reference_period,
      selected: r.selected,
      correct: r.outcome.correct,
      missed: r.outcome.missed,
      incorrect: r.outcome.incorrect,
      eliminated: q.eliminated,
      active_before_count: q.active_before.length,
      remaining_count: q.active_before.length - q.eliminated.length,
      points_lost: r.outcome.points_lost,
      glossary: q.glossary,
      remaining_after: r.outcome.remaining_after ?? left,
    };
  });
  const cur = status === 'in_progress' ? p.rounds[n] : null;
  const sum = (k: 'correct' | 'missed' | 'incorrect') => played.reduce((s, r) => s + r.outcome[k].length, 0);
  const remaining = last ? last.active_before.filter((id) => !last.eliminated.includes(id)) : p.initial_ids;
  return {
    id: practiceId(p.attempt_id),
    challenge_id: p.challenge_id,
    kind: 'daily',
    schedule_date: p.schedule_date,
    slot: null,
    mode: p.mode,
    continent: p.continent,
    initial_count: p.initial_ids.length,
    status,
    is_recovery: true,
    current_round: n + 1,
    round_count: p.round_count,
    starting_points: p.starting_points,
    mistakes_remaining: left,
    correct_count: sum('correct'),
    missed_count: sum('missed'),
    incorrect_count: sum('incorrect'),
    score: status === 'won' ? left : status === 'lost' ? 0 : null,
    started_at: started,
    finished_at: status === 'in_progress' ? null : new Date().toISOString(),
    completion_ms: status === 'in_progress' ? null : Date.now() - new Date(started).getTime(),
    current: cur
      ? {
          round_no: cur.round_no,
          statement: cur.statement,
          statement_i18n: cur.statement_i18n,
          category_id: cur.category_id,
          difficulty: cur.difficulty,
          active_ids: cur.active_before,
          is_final: cur.round_no === p.round_count,
          glossary: cur.glossary,
        }
      : null,
    history,
    remaining_ids: status === 'in_progress' ? null : remaining,
    hidden_country_id: status === 'in_progress' ? null : p.hidden_country_id,
    end_reason: status === 'won' ? 'won' : status === 'lost' ? (left === 0 ? 'out_of_points' : 'wrong_final_country') : null,
    final_country_id: finalDone && survivor.length === 1 ? survivor[0] : null,
    last_slot: 0,
    puzzle_no: p.puzzle_no,
    mystery: false,
    server_now: new Date().toISOString(),
  } as AttemptView;
}

/** One practice game at a time, kept in memory only. */
let game: { puzzle: PracticePuzzle; played: Played[]; started: string } | null = null;

export const practiceApi = {
  /** Fetches the finished puzzle (once per page load) and starts a fresh practice game. */
  async start(attemptId: string): Promise<AttemptView> {
    const puzzle =
      game?.puzzle.attempt_id === attemptId ? game.puzzle : await rpc('get_practice_puzzle', { p_attempt_id: attemptId }, puzzleSchema);
    game = { puzzle, played: [], started: new Date().toISOString() };
    return practiceView(puzzle, [], game.started);
  },
  submit(roundNo: number, selected: string[]): { outcome: RoundOutcome; attempt: AttemptView } {
    if (!game) throw new Error('attempt_finished');
    const { puzzle, played } = game;
    const q = puzzle.rounds[roundNo - 1];
    if (!q || roundNo !== played.length + 1) throw new Error('round_out_of_order');
    const before = puzzle.starting_points - played.reduce((s, r) => s + r.outcome.points_lost, 0);
    const s = scoreRound(q.active_before, q.eliminated, selected);
    // Scored exactly like public.submit_round: every miss and wrong pick costs a point, the final round too.
    const pointsLost = s.pointsLost;
    const outcome: RoundOutcome = {
      round_no: roundNo,
      correct: s.correct,
      missed: s.missed,
      incorrect: s.incorrect,
      eliminated: q.eliminated,
      points_lost: pointsLost,
      remaining_count: q.active_before.length - q.eliminated.length,
      remaining_after: Math.max(0, before - pointsLost),
    };
    game = { ...game, played: [...played, { selected, outcome }] };
    return { outcome, attempt: practiceView(puzzle, game.played, game.started) };
  },
};
