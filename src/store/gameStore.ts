import { create } from 'zustand';
import type { AttemptView, RoundOutcome } from '@/services/api';

export type Phase = 'idle' | 'playing' | 'submitting' | 'review' | 'finished';

interface GameState {
  attempt: AttemptView | null;
  phase: Phase;
  /** Selected country ids for the current round. Replaced (not mutated) on change. */
  selected: ReadonlySet<string>;
  /** Countries still in play this round. */
  active: ReadonlySet<string>;
  /** Countries in the challenge's initial pool (continent mode excludes others). */
  pool: ReadonlySet<string> | null;
  eliminated: ReadonlySet<string>;
  lastOutcome: RoundOutcome | null;
  pendingRequestId: string | null;
  focusId: string | null;
  load: (a: AttemptView) => void;
  toggle: (id: string) => void;
  clear: () => void;
  beginSubmit: () => string;
  submitFailed: () => void;
  applyResult: (outcome: RoundOutcome, a: AttemptView) => void;
  continueAfterReview: () => void;
  focus: (id: string | null) => void;
  reset: () => void;
}

function deriveEliminated(a: AttemptView): Set<string> {
  const out = new Set<string>();
  for (const h of a.history) for (const id of [...h.correct, ...h.missed]) out.add(id);
  return out;
}

export const useGameStore = create<GameState>((set, get) => ({
  attempt: null,
  phase: 'idle',
  selected: new Set(),
  active: new Set(),
  pool: null,
  eliminated: new Set(),
  lastOutcome: null,
  pendingRequestId: null,
  focusId: null,
  load: (a) => {
    const eliminated = deriveEliminated(a);
    const active = new Set(a.current?.active_ids ?? a.remaining_ids ?? []);
    const pool = new Set([...active, ...eliminated]);
    set({
      attempt: a,
      phase: a.status === 'in_progress' ? 'playing' : 'finished',
      selected: new Set(),
      active,
      pool: a.mode === 'continent' ? pool : null,
      eliminated,
      lastOutcome: null,
      pendingRequestId: null,
    });
  },
  toggle: (id) => {
    const s = get();
    if (s.phase !== 'playing' || !s.active.has(id)) return;
    const next = new Set(s.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ selected: next });
  },
  clear: () => set({ selected: new Set() }),
  beginSubmit: () => {
    // Reuse the same request id when retrying after a network failure so the
    // server can replay the stored result instead of scoring twice.
    const id = get().pendingRequestId ?? crypto.randomUUID();
    set({ phase: 'submitting', pendingRequestId: id });
    return id;
  },
  submitFailed: () => set({ phase: 'playing' }),
  applyResult: (outcome, a) => {
    const eliminated = new Set(get().eliminated);
    for (const id of [...outcome.correct, ...outcome.missed]) eliminated.add(id);
    set({ attempt: a, lastOutcome: outcome, phase: 'review', eliminated, pendingRequestId: null });
  },
  continueAfterReview: () => {
    const a = get().attempt;
    if (!a) return;
    if (a.status !== 'in_progress') {
      set({ phase: 'finished', selected: new Set() });
      return;
    }
    set({ phase: 'playing', selected: new Set(), active: new Set(a.current?.active_ids ?? []), lastOutcome: null });
  },
  focus: (id) => set({ focusId: id }),
  reset: () => set({ attempt: null, phase: 'idle', selected: new Set(), active: new Set(), pool: null, eliminated: new Set(), lastOutcome: null, pendingRequestId: null, focusId: null }),
}));
