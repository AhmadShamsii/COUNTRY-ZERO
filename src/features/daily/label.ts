import type { TFunction } from 'i18next';

export interface DailyPlace {
  mode: 'world' | 'continent' | string;
  continent: string | null;
  mystery?: boolean | null;
}

/** "Africa", "World" or "Mystery continent" (a mystery stays hidden until the map loads in the game). */
export function placeLabel(t: TFunction, p: DailyPlace, revealed = false): string {
  if (p.mode === 'world') return t('modes.world');
  if (p.mystery && !revealed) return t('daily.mystery');
  return p.continent ? t(`modes.${p.continent}`) : t('modes.continent');
}

/** Weekday name of an ISO date in the player's language ("Tuesday"). */
export function weekdayName(date: string, lang: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(lang, { weekday: 'long', timeZone: 'UTC' });
}

/** "#21 · Africa · Tuesday" (number and weekday left out when unknown). */
export function dailyLabel(t: TFunction, lang: string, p: DailyPlace & { puzzle_no?: number | null; date?: string | null }, revealed = false): string {
  return [p.puzzle_no ? `#${p.puzzle_no}` : null, placeLabel(t, p, revealed), p.date ? weekdayName(p.date, lang) : null].filter(Boolean).join(' · ');
}
