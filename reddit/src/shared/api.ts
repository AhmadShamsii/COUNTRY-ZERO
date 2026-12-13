import type { AttemptView } from '../../../src/services/api';
import type { PuzzleMeta } from './game';

export type MyStats = { played: number; won: number; streak: number; maxStreak: number; best: number };
export type BoardRow = { rank: number; name: string; score: number; me: boolean };
export type Board = { rows: BoardRow[]; me: BoardRow | null; players: number; won: number; loggedInPlayers: number };

export type InitResponse = {
  puzzle: PuzzleMeta | null;
  /** False on an older puzzle's post: it can still be played, but only the newest one extends a streak. */
  isLatest: boolean;
  attempt: AttemptView | null;
  loggedIn: boolean;
  username: string | null;
  stats: MyStats | null;
  board: Board | null;
  commented: boolean;
};

export type CommentRequest = { message?: string };
