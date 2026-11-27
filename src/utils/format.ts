export function formatDuration(ms: number, lang: string): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const nf = new Intl.NumberFormat(lang, { minimumIntegerDigits: 2 });
  return h > 0 ? `${h}:${nf.format(m)}:${nf.format(s)}` : `${m}:${nf.format(s)}`;
}

export function formatDate(date: string, lang: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  return new Intl.DateTimeFormat(lang, { ...opts, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

export function formatTime(iso: string, lang: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));
}

export function formatNumber(n: number, lang: string): string {
  return new Intl.NumberFormat(lang).format(n);
}

/** Picks a localized string from a {lang: text} map with English fallback. */
export function localized(map: Record<string, string> | null | undefined, fallback: string, lang: string): string {
  return (map && (map[lang] || map[lang.split('-')[0]])) || fallback;
}

/** The next daily reset (ms): the player's local midnight after the date `today` (YYYY-MM-DD), like Wordle. */
export function nextMidnight(today: string, tz: string): number {
  const [y, m, d] = today.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d + 1);
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess));
    const get = (k: string) => Number(parts.find((p) => p.type === k)?.value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
    return guess - (asUtc - guess);
  } catch {
    return guess;
  }
}
