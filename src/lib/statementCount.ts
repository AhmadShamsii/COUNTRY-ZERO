/**
 * Library statements carry the worldwide count ("Eliminate all 56 member countries of the Commonwealth").
 * In a continent game, or after earlier rounds, fewer of those countries are on the map, so a round shows
 * how many it actually eliminates. Mirrors public.statement_for_round in the database (gameplay uses that).
 */
export function statementForRound(s: string | null | undefined, n: number | null | undefined): string {
  if (!s) return s ?? '';
  if (n == null || !/^Eliminate (all|the) \d+ /.test(s)) return s;
  if (n === 1) return s.replace(/^Eliminate (all|the) \d+ /, 'Eliminate the 1 ').replace(/^Eliminate the 1 countries /, 'Eliminate the 1 country ');
  if (n === 2) return s.replace(/^Eliminate (all|the) \d+ /, 'Eliminate the 2 ');
  return s.replace(/^Eliminate (all|the) \d+ /, (_m, w: string) => `Eliminate ${w} ${n} `);
}
