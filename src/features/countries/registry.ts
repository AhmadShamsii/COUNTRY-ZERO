import data from '@/data/countries.json';
import type { ContinentGroup } from '@/lib/engine/types';

export interface Country {
  id: string;
  iso2: string | null;
  name: string;
  names: Record<string, string>;
  aliases: string[];
  continent: ContinentGroup | null;
  entityType: string;
  playable: boolean;
  exclusion: null | { code: string; sovereign?: string; note?: string };
  geometryId: string;
  featureId: number;
  label: [number, number];
  box: [number, number, number, number];
  small: boolean;
  search: string;
}

export const COUNTRIES = data as unknown as Country[];
export const BY_ID = new Map(COUNTRIES.map((c) => [c.id, c]));
export const BY_FEATURE = new Map(COUNTRIES.map((c) => [c.featureId, c]));
export const PLAYABLE = COUNTRIES.filter((c) => c.playable);
export const CONTINENT_ORDER: ContinentGroup[] = ['asia', 'europe', 'africa', 'americas_oceania'];

export function countryName(id: string, lang: string): string {
  const c = BY_ID.get(id);
  if (!c) return id;
  return c.names[lang] || c.name;
}

export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Matches a query against names in every language and aliases. */
export function matchesQuery(c: Country, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return c.search.includes(normalizedQuery);
}
