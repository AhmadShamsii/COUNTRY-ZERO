import { describe, expect, it } from 'vitest';
import { nextMidnight } from '@/utils/format';
import { dateEligibility, localDate, recoveryWindow } from '@/lib/engine/progression';

/** The daily puzzle resets at each player's local midnight (like Wordle). */
describe('local-midnight reset', () => {
  const iso = (ms: number) => new Date(ms).toISOString();

  it('finds the next local midnight in fixed-offset zones', () => {
    expect(iso(nextMidnight('2026-12-03', 'Asia/Karachi'))).toBe('2026-12-03T19:00:00.000Z'); // UTC+5
    expect(iso(nextMidnight('2026-12-03', 'Asia/Kolkata'))).toBe('2026-12-03T18:30:00.000Z'); // UTC+5:30
    expect(iso(nextMidnight('2026-12-03', 'Asia/Kathmandu'))).toBe('2026-12-03T18:15:00.000Z'); // UTC+5:45
    expect(iso(nextMidnight('2026-12-03', 'UTC'))).toBe('2026-12-04T00:00:00.000Z');
    expect(iso(nextMidnight('2026-12-03', 'Pacific/Kiritimati'))).toBe('2026-12-03T10:00:00.000Z'); // UTC+14
    expect(iso(nextMidnight('2026-12-03', 'Pacific/Pago_Pago'))).toBe('2026-12-04T11:00:00.000Z'); // UTC-11
  });

  it('handles daylight saving changes on the day itself', () => {
    // New York springs forward on 2026-03-08 at 2 AM: midnight before is EST, midnight after is EDT.
    expect(iso(nextMidnight('2026-03-07', 'America/New_York'))).toBe('2026-03-08T05:00:00.000Z');
    expect(iso(nextMidnight('2026-03-08', 'America/New_York'))).toBe('2026-03-09T04:00:00.000Z');
    // Falls back on 2026-11-01.
    expect(iso(nextMidnight('2026-10-31', 'America/New_York'))).toBe('2026-11-01T04:00:00.000Z');
    expect(iso(nextMidnight('2026-11-01', 'America/New_York'))).toBe('2026-11-02T05:00:00.000Z');
    // Europe changes at 01:00 UTC on 2026-03-29 and 2026-10-25.
    expect(iso(nextMidnight('2026-03-28', 'Europe/Berlin'))).toBe('2026-03-28T23:00:00.000Z');
    expect(iso(nextMidnight('2026-03-29', 'Europe/Berlin'))).toBe('2026-03-29T22:00:00.000Z');
    expect(iso(nextMidnight('2026-10-25', 'Europe/London'))).toBe('2026-10-26T00:00:00.000Z');
    // Southern hemisphere: Auckland moves to NZDT on 2026-09-27.
    expect(iso(nextMidnight('2026-09-27', 'Pacific/Auckland'))).toBe('2026-09-27T11:00:00.000Z');
  });

  it('gives each player their own calendar date for the same instant', () => {
    const t = new Date('2026-12-03T20:30:00Z');
    expect(localDate(t, 'Asia/Karachi')).toBe('2026-12-04'); // already past midnight
    expect(localDate(t, 'UTC')).toBe('2026-12-03');
    expect(localDate(t, 'America/Los_Angeles')).toBe('2026-12-03');
    expect(localDate(new Date('2026-12-03T18:59:59Z'), 'Asia/Karachi')).toBe('2026-12-03');
    expect(localDate(new Date('2026-12-03T19:00:00Z'), 'Asia/Karachi')).toBe('2026-12-04');
  });

  it('keeps the archive to the last 7 days, today included', () => {
    expect(recoveryWindow('2026-12-03')).toEqual({ from: '2026-11-27', to: '2026-12-03' });
    expect(dateEligibility('2026-12-03', '2026-12-03')).toBe('today');
    expect(dateEligibility('2026-11-27', '2026-12-03')).toBe('recoverable');
    expect(dateEligibility('2026-11-26', '2026-12-03')).toBe('expired');
    expect(dateEligibility('2026-12-04', '2026-12-03')).toBe('future');
  });
});
