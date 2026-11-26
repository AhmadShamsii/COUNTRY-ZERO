import type { AttemptView, HistoryRound, RoundOutcome } from '@/services/api';

/**
 * A three-round practice game on South America that runs entirely in the browser (nothing is sent to the
 * server or counted anywhere). It feeds the normal game screen through the same AttemptView shape.
 */
export const TUTORIAL_ID = 'tutorial';
export const TUTORIAL_POINTS = 10;
const POOL = ['ARG', 'BOL', 'BRA', 'CHL', 'COL', 'ECU', 'GUY', 'PER', 'PRY', 'SUR', 'URY', 'VEN'];
const HIDDEN = 'BRA';

type I18n = Record<string, string>;
interface Step {
  statement: string;
  statement_i18n: I18n;
  explanation: string;
  explanation_i18n: I18n;
  eliminated: string[];
  difficulty: number;
}

const STEPS: Step[] = [
  {
    statement: 'Eliminate the 2 landlocked countries (no coastline)',
    statement_i18n: {
      de: 'Eliminiere die 2 Binnenstaaten (ohne Küste)',
      es: 'Elimina los 2 países sin litoral (sin costa)',
      fr: 'Élimine les 2 pays enclavés (sans littoral)',
      pt: 'Elimine os 2 países sem litoral',
      ar: 'استبعد الدولتين غير الساحليتين (بلا سواحل)',
    },
    explanation: 'Bolivia and Paraguay are the only South American countries without a coastline.',
    explanation_i18n: {},
    eliminated: ['BOL', 'PRY'],
    difficulty: 1,
  },
  {
    statement: 'Eliminate all 4 countries with a Pacific Ocean coastline',
    statement_i18n: {
      de: 'Eliminiere alle 4 Länder mit Pazifikküste',
      es: 'Elimina los 4 países con costa en el océano Pacífico',
      fr: 'Élimine les 4 pays bordés par l’océan Pacifique',
      pt: 'Elimine os 4 países com costa no oceano Pacífico',
      ar: 'استبعد الدول الأربع المطلة على المحيط الهادئ',
    },
    explanation: 'Colombia, Ecuador, Peru and Chile all touch the Pacific.',
    explanation_i18n: {},
    eliminated: ['CHL', 'COL', 'ECU', 'PER'],
    difficulty: 1,
  },
  {
    statement: 'Final round: eliminate every country where Portuguese is NOT an official language',
    statement_i18n: {
      de: 'Finale: Eliminiere jedes Land, in dem Portugiesisch KEINE Amtssprache ist',
      es: 'Ronda final: elimina todos los países donde el portugués NO es idioma oficial',
      fr: 'Manche finale : élimine chaque pays où le portugais n’est PAS langue officielle',
      pt: 'Rodada final: elimine todos os países onde o português NÃO é língua oficial',
      ar: 'الجولة الأخيرة: استبعد كل دولة ليست البرتغالية لغة رسمية فيها',
    },
    explanation: 'Brazil is the only Portuguese-speaking country in South America, so it is the last one standing.',
    explanation_i18n: {},
    eliminated: ['ARG', 'GUY', 'SUR', 'URY', 'VEN'],
    difficulty: 2,
  },
];

interface TState {
  rounds: { selected: string[]; outcome: RoundOutcome }[];
  started: string;
}

function remainingAfter(n: number): string[] {
  const out = new Set(STEPS.slice(0, n).flatMap((s) => s.eliminated));
  return POOL.filter((id) => !out.has(id));
}

function view(st: TState): AttemptView {
  const n = st.rounds.length;
  const pointsLost = st.rounds.reduce((a, r) => a + r.outcome.points_lost, 0);
  const left = Math.max(0, TUTORIAL_POINTS - pointsLost);
  const finalDone = n === STEPS.length;
  const survivor = finalDone ? remainingAfter(n - 1).filter((id) => !st.rounds[n - 1].selected.includes(id)) : [];
  const status: AttemptView['status'] = left === 0 ? 'lost' : finalDone ? (survivor.length === 1 && survivor[0] === HIDDEN ? 'won' : 'lost') : 'in_progress';
  const history: HistoryRound[] = st.rounds.map((r, i) => ({
    round_no: i + 1,
    question_id: null,
    statement: STEPS[i].statement,
    statement_i18n: STEPS[i].statement_i18n,
    category_id: 'geography',
    difficulty: STEPS[i].difficulty,
    explanation: STEPS[i].explanation,
    explanation_i18n: STEPS[i].explanation_i18n,
    source_name: null,
    source_url: null,
    reference_period: null,
    selected: r.selected,
    correct: r.outcome.correct,
    missed: r.outcome.missed,
    incorrect: r.outcome.incorrect,
    eliminated: STEPS[i].eliminated,
    active_before_count: remainingAfter(i).length,
    remaining_count: remainingAfter(i + 1).length,
    points_lost: r.outcome.points_lost,
    remaining_after: r.outcome.remaining_after ?? left,
  }));
  const cur = status === 'in_progress' ? STEPS[n] : null;
  const sum = (k: 'correct' | 'missed' | 'incorrect') => st.rounds.reduce((a, r) => a + r.outcome[k].length, 0);
  return {
    id: TUTORIAL_ID,
    challenge_id: TUTORIAL_ID,
    kind: 'continent',
    schedule_date: null,
    slot: null,
    mode: 'continent',
    continent: 'practice',
    initial_count: POOL.length,
    status,
    is_recovery: false,
    current_round: n + 1,
    round_count: STEPS.length,
    starting_points: TUTORIAL_POINTS,
    mistakes_remaining: left,
    correct_count: sum('correct'),
    missed_count: sum('missed'),
    incorrect_count: sum('incorrect'),
    score: status === 'won' ? left : status === 'lost' ? 0 : null,
    started_at: st.started,
    finished_at: status === 'in_progress' ? null : new Date().toISOString(),
    completion_ms: null,
    current: cur
      ? {
          round_no: n + 1,
          statement: cur.statement,
          statement_i18n: cur.statement_i18n,
          category_id: 'geography',
          difficulty: cur.difficulty,
          active_ids: remainingAfter(n),
          is_final: n + 1 === STEPS.length,
        }
      : null,
    history,
    remaining_ids: status === 'in_progress' ? null : remainingAfter(n),
    hidden_country_id: status === 'in_progress' ? null : HIDDEN,
    end_reason: status === 'won' ? 'won' : status === 'lost' ? (left === 0 ? 'out_of_points' : 'wrong_final_country') : null,
    final_country_id: finalDone && survivor.length === 1 ? survivor[0] : null,
    last_slot: 0,
    server_now: new Date().toISOString(),
  } as AttemptView;
}

let state: TState = { rounds: [], started: new Date().toISOString() };

export const tutorialApi = {
  start(): AttemptView {
    state = { rounds: [], started: new Date().toISOString() };
    return view(state);
  },
  /** The correct answer for the current round (used by the coach to point at a country). */
  answers(round: number): string[] {
    return STEPS[round - 1]?.eliminated ?? [];
  },
  submit(roundNo: number, selected: string[]): { outcome: RoundOutcome; attempt: AttemptView } {
    const step = STEPS[roundNo - 1];
    if (!step || roundNo !== state.rounds.length + 1) throw new Error('round_out_of_order');
    const correct = selected.filter((id) => step.eliminated.includes(id));
    const incorrect = selected.filter((id) => !step.eliminated.includes(id));
    const missed = step.eliminated.filter((id) => !selected.includes(id));
    const before = TUTORIAL_POINTS - state.rounds.reduce((a, r) => a + r.outcome.points_lost, 0);
    const lost = missed.length + incorrect.length;
    const outcome: RoundOutcome = {
      round_no: roundNo,
      correct,
      missed,
      incorrect,
      eliminated: step.eliminated,
      points_lost: lost,
      remaining_count: remainingAfter(roundNo).length,
      remaining_after: Math.max(0, before - lost),
    };
    state = { ...state, rounds: [...state.rounds, { selected, outcome }] };
    return { outcome, attempt: view(state) };
  },
};

const DONE_KEY = 'cz.tutorial';
export function tutorialStatus(): 'done' | 'skipped' | null {
  try {
    const v = localStorage.getItem(DONE_KEY);
    return v === 'done' || v === 'skipped' ? v : null;
  } catch {
    return 'skipped'; // no storage: never nag
  }
}
export function setTutorialStatus(v: 'done' | 'skipped') {
  try {
    localStorage.setItem(DONE_KEY, v);
  } catch {
    /* storage unavailable */
  }
}
