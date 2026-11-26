/**
 * Calendar/cooldown helpers. The server (SQL) is authoritative; these mirror the
 * same rules for display and are covered by the same test cases.
 */
export const COOLDOWN_HOURS = 12;
export const RECOVERY_DAYS = 7; // today + previous 6 calendar days

/** Calendar date (YYYY-MM-DD) of an instant in an IANA timezone. */
export function localDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function recoveryWindow(today: string): { from: string; to: string } {
  return { from: addDays(today, -(RECOVERY_DAYS - 1)), to: today };
}

export type DateEligibility = 'future' | 'today' | 'recoverable' | 'expired';
export function dateEligibility(date: string, today: string): DateEligibility {
  if (date > today) return 'future';
  if (date === today) return 'today';
  return date >= recoveryWindow(today).from ? 'recoverable' : 'expired';
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function cooldownUntil(finishedAt: Date): Date {
  return new Date(finishedAt.getTime() + COOLDOWN_HOURS * 3600_000);
}

export function cooldownActive(until: Date | null, now: Date): boolean {
  return !!until && until.getTime() > now.getTime();
}

/** Does finishing this attempt start the shared cooldown? Only finishing the day's last challenge does, won or lost. */
export function startsCooldown(_won: boolean, slot: number, lastSlotOfDate: number): boolean {
  return slot >= lastSlotOfDate;
}

export interface SlotAttempt {
  slot: number;
  status: 'in_progress' | 'won' | 'lost' | null;
}
export function monthGrid(year: number, month: number): string[] {
  // month: 1-12. Returns all dates in the month.
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${year}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
}
