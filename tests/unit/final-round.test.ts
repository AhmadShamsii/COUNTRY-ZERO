import { describe, expect, it } from 'vitest';
import { finalGroup, hiddenStandsOut } from '@/lib/engine/generator';
import { COUNTRY_AREA } from '@/lib/engine/areas';

/** No obvious last round (2026-12-03): the hidden country must not be the only one from its area. */
describe('final round is not obvious', () => {
  const grp = (ids: string[]) => ids.map((id) => COUNTRY_AREA[id] ?? null);

  it('refuses five Oceania countries and one South American one', () => {
    const ids = ['FJI', 'WSM', 'SLB', 'TON', 'VUT', 'URY'];
    expect(hiddenStandsOut(grp(ids), [0, 1, 2, 3, 4], 5)).toBe(true);
  });

  it('refuses five Caribbean countries and one from Central America', () => {
    const ids = ['BHS', 'BRB', 'GRD', 'HTI', 'TTO', 'HND'];
    expect(hiddenStandsOut(grp(ids), [0, 1, 2, 3, 4], 5)).toBe(true);
  });

  it('accepts a final round where another country shares the hidden country’s area', () => {
    const ids = ['FJI', 'WSM', 'SLB', 'ARG', 'TON', 'URY'];
    expect(hiddenStandsOut(grp(ids), [0, 1, 2, 3, 4], 5)).toBe(false);
  });

  it('uses the continent in World and the area in Continents', () => {
    expect(finalGroup('world', { id: 'URY', continent: 'americas_oceania' })).toBe('americas_oceania');
    expect(finalGroup('continent', { id: 'URY', continent: 'americas_oceania' })).toBe('south_america');
    expect(finalGroup('continent', { id: 'FJI', continent: 'americas_oceania' })).toBe('oceania');
  });

  it('gives every playable country an area', () => {
    expect(Object.keys(COUNTRY_AREA).length).toBe(195);
  });
});
