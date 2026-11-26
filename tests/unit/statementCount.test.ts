import { describe, expect, it } from 'vitest';
import { statementForRound } from '@/lib/statementCount';

describe('statementForRound', () => {
  it('shows how many countries the round eliminates', () => {
    expect(statementForRound('Eliminate all 56 member countries of the Commonwealth.', 4)).toBe('Eliminate all 4 member countries of the Commonwealth.');
    expect(statementForRound('Eliminate all 8 countries bordering Türkiye.', 2)).toBe('Eliminate the 2 countries bordering Türkiye.');
    expect(statementForRound('Eliminate the 15 countries that were once Soviet republics.', 1)).toBe('Eliminate the 1 country that were once Soviet republics.');
    expect(statementForRound('Eliminate all 11 ASEAN members.', 11)).toBe('Eliminate all 11 ASEAN members.');
  });
  it('leaves other statements alone', () => {
    expect(statementForRound('Which country is it?', 3)).toBe('Which country is it?');
  });
});
