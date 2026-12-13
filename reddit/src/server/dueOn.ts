import type { ContinentGroup } from '../../../src/lib/engine/types';

const CONTINENTS: ContinentGroup[] = ['europe', 'africa', 'asia', 'americas_oceania'];

/** Which puzzle is due on a UTC date. Mystery days pick a continent from the date (never the previous day's). */
export function dueOn(date: string, previousContinent: string | null): { mode: 'world' | 'continent'; continent: ContinentGroup | null; mystery: boolean } {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 Sunday
  if (dow === 0) return { mode: 'world', continent: null, mystery: false };
  if (dow >= 1 && dow <= 4) return { mode: 'continent', continent: CONTINENTS[dow - 1]!, mystery: false };
  const options = CONTINENTS.filter((c) => c !== previousContinent);
  let h = 0;
  for (const ch of date) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { mode: 'continent', continent: options[h % options.length]!, mystery: true };
}

