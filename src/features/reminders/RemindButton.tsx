import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { enablePush, pushSupported, reminderApi, type Reminder } from './reminders';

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
export function RemindButton({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const { session, isGuest } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reminder'], queryFn: reminderApi.get, enabled: !!session, staleTime: 60_000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = q.data;
  if (!session || !r) return null;
  const time = reminderTime(r.hour, i18n.language);
  const canPush = pushSupported();
  const canEmail = r.email && !isGuest;

  if (r.on && (canEmail || r.push > 0))
    return (
      <p className={className} data-testid="reminder-on">
        🔔 {t('reminder.on', { time })}{' '}
        <Link to="/profile#reminders" className="underline">
          {t('reminder.change')}
        </Link>
      </p>
    );
  if (!canEmail && !canPush)
    return (
      <p className={className} data-testid="reminder-signin">
        🔔{' '}
        <Link to={`/login?next=${encodeURIComponent('/profile#reminders')}`} className="underline">
          {t('reminder.signIn', { time })}
        </Link>
      </p>
    );

  const turnOn = async () => {
    setBusy(true);
    setError(null);
    try {
      const next: Reminder = canEmail ? await reminderApi.set(true) : await enablePush();
      qc.setQueryData(['reminder'], next);
    } catch (e) {
      setError(reminderError(t, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={className}>
      <Button variant="outline" className="w-full" onClick={() => void turnOn()} disabled={busy} data-testid="remind-me">
        {busy ? <span className="cz-spinner" aria-hidden /> : <span aria-hidden>🔔</span>} {t('reminder.button')}
      </Button>
      <p className="mt-1 text-xs text-[var(--muted)]">
        {canEmail ? t('reminder.emailHint', { time }) : t('reminder.pushHint', { time })}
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
