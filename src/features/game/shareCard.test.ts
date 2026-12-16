import { describe, expect, it } from 'vitest';
import { rareRound, shareText, squares } from '@/features/game/shareCard';
import { emojiGrid, previewTitle, headLine } from '../../../pages-lib/share';
import type { AttemptView } from '@/services/api';

const round = (points_lost: number) => ({ points_lost }) as AttemptView['history'][number];

describe('share text', () => {
  it('always shows every round, with black squares for rounds not reached', () => {
    expect(squares([0, 2, 9], 10, true)).toBe('🟩🟨🟥⬛⬛⬛⬛⬛⬛⬛');
    expect(squares([0, 0, 1, 0, 5, 0, 0, 0, 0, 0], 10, false)).toBe('🟩🟩🟨🟩🟥🟩🟩🟩🟩🟩');
  });

  it('matches the daily format with puzzle number, place, outcome, streak and short link', () => {
    const a = {
      kind: 'daily', mode: 'continent', continent: 'africa', status: 'won', score: 21, starting_points: 25, round_count: 10, hidden_country_id: 'FRA',
      history: [0, 0, 1, 0, 5, 0, 0, 0, 0, 0].map(round),
    } as unknown as AttemptView;
    const text = shareText(a, { share_id: 'abc2345', puzzle_no: 21, last_slot: 1, streak: 3 }, 'Africa');
    expect(text).toBe('Kliminate #21 🌍 Africa\n🟩🟩🟨🟩🟥🟩🟩🟩🟩🟩\n🛡️ Survived all 10 rounds · 21/25 · 🔥3\nCan you beat my score? 👇\n' + window.location.origin + '/c/abc2345?ref=share');
    expect(text).not.toContain('FRA');
  });

  it('uses the same layout for Continents, with the round a loss ended in', () => {
    const a = { kind: 'continent', mode: 'continent', continent: 'asia', status: 'lost', score: 0, starting_points: 25, round_count: 7, history: [0, 30].map(round) } as unknown as AttemptView;
    expect(shareText(a, { share_id: 'xyz2345', puzzle_no: null, last_slot: 0, streak: 0 }, 'Asia')).toBe(
      'Kliminate 🌏 Asia\n🟩🟥⬛⬛⬛⬛⬛\n💀 Knocked out in round 2 of 7\nCan you survive it? 👇\n' + window.location.origin + '/c/xyz2345?ref=share',
    );
  });

  it('builds the link preview title and grid on the server the same way', () => {
    const s = { share_id: 'abc2345', kind: 'daily', mode: 'world', continent: null, slot: 2, last_slot: 3, puzzle_no: 42, round_count: 10,
      sharer: { name: null, status: 'won', score: 87, starting_points: 100, rounds_played: 10, strip: [0, 0, 1, 0, 5, 0, 0, 0, 0, 0] } };
    expect(previewTitle(s)).toBe('Can you beat 87/100 on Kliminate #42?');
    expect(headLine(s)).toBe('#42 · World');
    expect(emojiGrid(s)).toBe('🟩🟩🟨🟩🟥🟩🟩🟩🟩🟩');
  });
});

describe('share text on a loss', () => {
  it('says so close in the final round and adds how far the player got', () => {
    const a = { kind: 'daily', mode: 'continent', continent: 'europe', status: 'lost', score: 0, starting_points: 25, round_count: 3, history: [0, 2, 30].map(round) } as unknown as AttemptView;
    const text = shareText(a, { share_id: 'q', puzzle_no: 5, last_slot: 1, streak: 0, beat_pct: 40 }, 'Europe');
    expect(text).toContain('😬 So close! Out in the final round');
    expect(text).toContain('Still got further than 40% of players');
  });
  it('calls a game with no point lost flawless', () => {
    const a = { kind: 'daily', mode: 'world', continent: null, status: 'won', score: 100, starting_points: 100, round_count: 2, history: [0, 0].map(round) } as unknown as AttemptView;
    expect(shareText(a, null, 'World')).toContain('🏆 Flawless! Survived all 2 rounds · 100/100');
  });
});

describe('rareRound', () => {
  const a = { history: [{ round_no: 1, points_lost: 0 }, { round_no: 2, points_lost: 0 }, { round_no: 3, points_lost: 2 }] } as unknown as AttemptView;
  it('picks the rarest round aced, only at 25% or below', () => {
    expect(rareRound(a, { '1': 60, '2': 20, '3': 5 })).toEqual({ round: 2, pct: 20 });
    expect(rareRound(a, { '1': 60, '2': 40 })).toBeNull();
    expect(rareRound(a, null)).toBeNull();
  });
});
