import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { api } from '@/services/api';
import { placeLabel } from '@/features/daily/label';
import { enablePush, pushPermission, pushSupported, refreshPush, reminderApi, type Reminder } from './reminders';
import { isPortal } from '@/lib/portal';

/** Tomorrow's date (YYYY-MM-DD) in the reminder's saved time zone, or the browser's when none is saved. */
function localTomorrow(timeZone?: string | null) {
  let today: string;
  try {
    today = new Intl.DateTimeFormat('en-CA', timeZone ? { timeZone } : undefined).format(new Date());
  } catch {
    today = new Intl.DateTimeFormat('en-CA').format(new Date());
  }
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Which challenge is due tomorrow (World, a continent, or a mystery continent), from the public schedule. */
export function useTomorrow(timeZone?: string | null) {
  const date = localTomorrow(timeZone);
  const q = useQuery({ queryKey: ['public-today', date], queryFn: () => api.publicToday(date), staleTime: 10 * 60_000 });
  // The server clamps the date to one day around its own; a different date back means tomorrow is not known yet.
  return { data: q.data?.date === date ? q.data : undefined, isLoading: q.isLoading };
}

/** Local clock time of the reminder hour ("11:00 AM"), in the player's language. */
export function reminderTime(hour: number, lang: string) {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' });
}

/** Error text for a failed reminder action. */
export function reminderError(t: (k: string) => string, e: unknown) {
  const m = (e as Error)?.message;
  return m === 'push_denied' ? t('reminder.denied') : t('reminder.failed');
}

/**
 * "Remind me tomorrow" on the end screen and the home page. Accounts with an email get an email at 11 AM local time;
 * guests get a browser notification (where the browser supports it) or are asked to sign in for email.
 */
function RemindButtonImpl({ className, noTomorrow }: { className?: string; noTomorrow?: boolean }) {
  const { t, i18n } = useTranslation();
  const { session, isGuest } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reminder'], queryFn: reminderApi.get, enabled: !!session, staleTime: 60_000 });
  const tomorrowQ = useTomorrow(q.data?.timezone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = q.data;
  useEffect(() => {
    if (r) void refreshPush(r).then((next) => next && qc.setQueryData(['reminder'], next));
  }, [r, qc]);
  if (!session || !r) return null;
  // "Tomorrow: Asia." so players know what they would be reminded about (Ahmad 2026-12-04).
  const place = tomorrowQ.data && !noTomorrow ? placeLabel(t, tomorrowQ.data.due) : null;
  const tomorrow = (on: boolean) =>
    place ? (
      <span className="font-semibold text-[var(--text)]" data-testid="reminder-tomorrow">
        {t(on ? 'reminder.tomorrowOn' : 'reminder.tomorrow', { place })}{' '}
      </span>
    ) : null;
  const time = reminderTime(r.hour, i18n.language);
  const canPush = pushSupported() && pushPermission() !== 'denied';
  const canEmail = r.email && !isGuest;

  if (r.on && (canEmail || r.push > 0))
    return (
      <p className={className} data-testid="reminder-on">
        🔔 {tomorrow(true)}
        {t('reminder.on', { time })}{' '}
        <Link to="/profile#reminders" className="underline">
          {t('reminder.change')}
        </Link>
      </p>
    );
  if (!canEmail && !canPush)
    return (
      <p className={className} data-testid="reminder-signin">
        🔔 {tomorrow(false)}
        <Link to={`/login?next=${encodeURIComponent('/profile#reminders')}`} className="underline">
          {t('reminder.signIn', { time })}
        </Link>
      </p>
    );

  const turnOn = async () => {
    setBusy(true);
    setError(null);
    try {
      let next: Reminder;
      if (canEmail) {
        next = await reminderApi.set(true);
        // One tap turns on both: the email, and a browser notification where the browser allows it (Ahmad 2026-12-08).
        if (canPush) next = await enablePush().catch(() => next);
      } else next = await enablePush();
      qc.setQueryData(['reminder'], next);
    } catch (e) {
      setError(reminderError(t, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={className}>
      {place && (
        <p className="mb-1.5 font-game font-extrabold" data-testid="reminder-tomorrow">
          {t('reminder.tomorrow', { place })}
        </p>
      )}
      <Button variant="outline" className="w-full" onClick={() => void turnOn()} disabled={busy} data-testid="remind-me">
        {busy ? <span className="cz-spinner" aria-hidden /> : <span aria-hidden>🔔</span>} {t('reminder.button')}
      </Button>
      <p className="mt-1 text-xs text-[var(--muted)]">
        {canEmail ? t(canPush ? 'reminder.bothHint' : 'reminder.emailHint', { time }) : t('reminder.pushHint', { time })}
        {!canEmail && (
          <>
            {' '}
            <Link to={`/login?next=${encodeURIComponent('/profile#reminders')}`} className="underline">
              {t('reminder.orEmail')}
            </Link>
          </>
        )}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-xs font-semibold text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
}

/** Hidden in portal builds: portals forbid links to the game elsewhere. */
export const RemindButton = (isPortal ? () => null : RemindButtonImpl) as typeof RemindButtonImpl;
