/**
 * Kliminate game rules for the Reddit app: the same rules as kliminate.com (docs/GAME_RULES.md), applied to a stored
 * puzzle snapshot. Pure functions, so the server can run them and tests can check them. The server is authoritative:
 * the browser only ever sees the current round, and the hidden country once the game is over.
 */
import type { AttemptView, HistoryRound, RoundOutcome } from '../../../src/services/api';
import { statementForRound } from '../../../src/lib/statementCount';

export type Mode = 'world' | 'continent';

export type PuzzleRound = {
  versionId: string;
  questionId: string;
  statement: string;
  category: string;
  difficulty: number;
  explanation: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  referencePeriod: string | null;
  activeBefore: string[];
  eliminated: string[];
};

export type Puzzle = {
  /** UTC date the puzzle was posted (YYYY-MM-DD). */
  date: string;
  no: number;
  mode: Mode;
  continent: string | null;
  mystery: boolean;
  startingPoints: number;
  hidden: string;
  initial: string[];
  rounds: PuzzleRound[];
  postId: string | null;
};

/** What the lobby may know about a puzzle before it is played (no answers). */
export type PuzzleMeta = Pick<Puzzle, 'date' | 'no' | 'mode' | 'continent' | 'mystery' | 'startingPoints'> & { roundCount: number; initialCount: number };

export type AttemptState = {
  date: string;
  started: string;
  rounds: { selected: string[]; outcome: RoundOutcome }[];
  finishedAt: string | null;
};

export class GameError extends Error {}

export const meta = (p: Puzzle): PuzzleMeta => ({
  date: p.date,
  no: p.no,
  mode: p.mode,
  continent: p.mystery ? null : p.continent,
  mystery: p.mystery,
  startingPoints: p.startingPoints,
  roundCount: p.rounds.length,
  initialCount: p.initial.length,
});

const remainingAfter = (p: Puzzle, n: number): string[] => (n < p.rounds.length ? p.rounds[n]!.activeBefore : []);
const pointsLeft = (p: Puzzle, st: AttemptState) => Math.max(0, p.startingPoints - st.rounds.reduce((a, r) => a + r.outcome.points_lost, 0));

function status(p: Puzzle, st: AttemptState): { status: AttemptView['status']; survivor: string | null; reason: AttemptView['end_reason'] } {
  const n = st.rounds.length;
  if (n > 0 && pointsLeft(p, st) === 0) return { status: 'lost', survivor: null, reason: 'out_of_points' };
  if (n < p.rounds.length) return { status: 'in_progress', survivor: null, reason: null };
  const last = p.rounds[n - 1]!;
  const sel = new Set(st.rounds[n - 1]!.selected);
  const left = last.activeBefore.filter((id) => !sel.has(id));
  const survivor = left.length === 1 ? left[0]! : null;
  return survivor === p.hidden ? { status: 'won', survivor, reason: 'won' } : { status: 'lost', survivor, reason: 'wrong_final_country' };
}

export function isFinished(p: Puzzle, st: AttemptState) {
  return status(p, st).status !== 'in_progress';
}

/** The attempt as the shared game screen reads it (same shape as kliminate.com's get_attempt). */
export function view(p: Puzzle, st: AttemptState, now = new Date()): AttemptView {
  const n = st.rounds.length;
  const s = status(p, st);
  const over = s.status !== 'in_progress';
  const left = pointsLeft(p, st);
  const history: HistoryRound[] = st.rounds.map((r, i) => {
    const round = p.rounds[i]!;
    return {
      round_no: i + 1,
      question_id: round.questionId,
      statement: statementForRound(round.statement, round.eliminated.length),
      statement_i18n: {},
      category_id: round.category,
      difficulty: round.difficulty,
      explanation: round.explanation,
      explanation_i18n: {},
      source_name: round.sourceName,
      source_url: null, // Reddit apps may not link out; the source is named instead.
      reference_period: round.referencePeriod,
      selected: r.selected,
      correct: r.outcome.correct,
      missed: r.outcome.missed,
      incorrect: r.outcome.incorrect,
      eliminated: round.eliminated,
      active_before_count: round.activeBefore.length,
      remaining_count: r.outcome.remaining_count ?? remainingAfter(p, i + 1).length,
      points_lost: r.outcome.points_lost,
      remaining_after: r.outcome.remaining_after ?? 0,
    };
  });
  const cur = !over ? p.rounds[n]! : null;
  const sum = (k: 'correct' | 'missed' | 'incorrect') => st.rounds.reduce((a, r) => a + r.outcome[k].length, 0);
  const finishedAt = over ? (st.finishedAt ?? now.toISOString()) : null;
  return {
    id: p.date,
    challenge_id: p.date,
    kind: 'daily',
    schedule_date: p.date,
    slot: 1,
    mode: p.mode,
    continent: p.continent,
    initial_count: p.initial.length,
    status: s.status,
    is_recovery: false,
    current_round: Math.min(n + 1, p.rounds.length),
    round_count: p.rounds.length,
    starting_points: p.startingPoints,
    mistakes_remaining: left,
    correct_count: sum('correct'),
    missed_count: sum('missed'),
    incorrect_count: sum('incorrect'),
    score: s.status === 'won' ? left : s.status === 'lost' ? 0 : null,
    started_at: st.started,
    finished_at: finishedAt,
    completion_ms: finishedAt ? Math.max(0, Date.parse(finishedAt) - Date.parse(st.started)) : null,
    current: cur
      ? {
          round_no: n + 1,
          statement: statementForRound(cur.statement, cur.eliminated.length),
          statement_i18n: {},
          category_id: cur.category,
          difficulty: cur.difficulty,
          active_ids: cur.activeBefore,
          is_final: n + 1 === p.rounds.length,
        }
      : null,
    history,
    remaining_ids: over ? (s.survivor ? [s.survivor] : remainingAfter(p, n)) : null,
    hidden_country_id: over ? p.hidden : null,
    end_reason: s.reason,
    final_country_id: s.survivor,
    last_slot: 1,
    puzzle_no: p.no,
    mystery: p.mystery,
    server_now: now.toISOString(),
  };
}

export function newAttempt(p: Puzzle, now = new Date()): AttemptState {
  return { date: p.date, started: now.toISOString(), rounds: [], finishedAt: null };
}

/**
 * Scores one round. Throws GameError with kliminate.com's error codes (round_out_of_order, attempt_finished,
 * invalid_selection, final_must_leave_one) so the shared game screen shows the right message.
 */
export function submit(p: Puzzle, st: AttemptState, roundNo: number, selectedIn: unknown, now = new Date()): { state: AttemptState; outcome: RoundOutcome; replayed: boolean } {
  if (isFinished(p, st)) {
    const prev = st.rounds[roundNo - 1];
    if (prev && roundNo === st.rounds.length) return { state: st, outcome: prev.outcome, replayed: true };
    throw new GameError('attempt_finished');
  }
  if (roundNo === st.rounds.length && st.rounds[roundNo - 1]) return { state: st, outcome: st.rounds[roundNo - 1]!.outcome, replayed: true };
  if (roundNo !== st.rounds.length + 1) throw new GameError('round_out_of_order');
  if (!Array.isArray(selectedIn) || selectedIn.length > 300 || !selectedIn.every((x) => typeof x === 'string')) throw new GameError('invalid_selection');
  const round = p.rounds[roundNo - 1]!;
  const active = new Set(round.activeBefore);
  const selected = [...new Set(selectedIn as string[])];
  if (selected.length === 0 || selected.some((id) => !active.has(id))) throw new GameError('invalid_selection');
  const isFinal = roundNo === p.rounds.length;
  if (isFinal && round.activeBefore.length - selected.length !== 1) throw new GameError('final_must_leave_one');
  const elim = new Set(round.eliminated);
  const correct = selected.filter((id) => elim.has(id));
  const incorrect = selected.filter((id) => !elim.has(id));
  const missed = round.eliminated.filter((id) => !selected.includes(id));
  const before = pointsLeft(p, st);
  const lost = missed.length + incorrect.length;
  const outcome: RoundOutcome = {
    round_no: roundNo,
    correct,
    missed,
    incorrect,
    eliminated: round.eliminated,
    points_lost: lost,
    remaining_count: isFinal ? round.activeBefore.length - selected.length : remainingAfter(p, roundNo).length,
    remaining_after: Math.max(0, before - lost),
  };
  const next: AttemptState = { ...st, rounds: [...st.rounds, { selected, outcome }] };
  if (isFinished(p, next)) next.finishedAt = now.toISOString();
  return { state: next, outcome, replayed: false };
}
