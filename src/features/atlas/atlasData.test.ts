import { describe, expect, it } from 'vitest';
import atlas from '@/data/atlas.json';
import { COUNTRIES } from '@/features/countries/registry';
import { mistakesOf } from '@/features/game/ResultExtras';
import { atlasPath, currencyName, languageName, matchesFilter, placeBySlug, rankOf, slugOf, type Atlas } from './atlasData';

const A = atlas as unknown as Atlas;

describe('UNIT-ATLAS atlas data', () => {
  it('UNIT-ATLAS-01 every place on the map has an entry, with a capital or a note', () => {
    for (const c of COUNTRIES) {
      const p = A[c.id];
      expect(p, c.id).toBeTruthy();
      if (c.playable) expect(p.cap || p.note, c.id).toBeTruthy();
      if (c.entityType === 'disputed_area' || c.entityType === 'contested_state') expect(p.note, c.id).toBeTruthy();
    }
    expect(Object.keys(A).length).toBe(COUNTRIES.length);
  });
  it('UNIT-ATLAS-02 playable countries carry population, area, languages and neighbour ids from the game data', () => {
    for (const c of COUNTRIES.filter((x) => x.playable)) {
      const p = A[c.id];
      expect(p.pop, c.id).toBeGreaterThan(0);
      expect(p.area, c.id).toBeGreaterThan(0);
      expect(p.lang?.length, c.id).toBeGreaterThan(0);
      for (const n of p.nb ?? []) expect(COUNTRIES.some((x) => x.id === n), `${c.id}->${n}`).toBe(true);
    }
  });
  it('UNIT-ATLAS-03 slugs are unique and lead back to the same place', () => {
    const slugs = COUNTRIES.map(slugOf);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const c of COUNTRIES) expect(placeBySlug(slugOf(c))?.id).toBe(c.id);
    expect(atlasPath('PAK')).toBe('/atlas/pakistan');
    expect(placeBySlug('nope')).toBeNull();
  });
  it('UNIT-ATLAS-04 filters split the map without losing places', () => {
    const regions = ['europe', 'asia', 'africa', 'americas_oceania', 'territory', 'disputed'] as const;
    const covered = new Set(regions.flatMap((f) => COUNTRIES.filter((c) => matchesFilter(c, f)).map((c) => c.id)));
    expect(COUNTRIES.filter((c) => c.playable).every((c) => covered.has(c.id))).toBe(true);
    expect(COUNTRIES.filter((c) => matchesFilter(c, 'disputed')).length).toBeGreaterThanOrEqual(25);
  });
  it('UNIT-ATLAS-05 ranks and names', () => {
    expect(rankOf(A, 'RUS', 'area')).toBe(1);
    expect(rankOf(A, 'X_HKG', 'pop')).toBeNull();
    expect(languageName('spa', 'en')).toBe('Spanish');
    expect(languageName('khi', 'en')).toBe('Khoisan');
    expect(currencyName('PKR', 'en')).toMatch(/Pakistani/);
  });
  it('UNIT-ATLAS-06 the end screen lists missed and wrong countries, latest round first, once each', () => {
    const r = (missed: string[], incorrect: string[]) => ({ missed, incorrect }) as never;
    expect(mistakesOf({ history: [r(['FRA'], ['DEU']), r(['ITA', 'FRA'], [])] })).toEqual(['ITA', 'FRA', 'DEU']);
  });
});
