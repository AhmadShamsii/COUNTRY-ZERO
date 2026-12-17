import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { z } from 'zod';
import { rpc } from '@/services/api';
import { disableReminders, enablePush, pushPermission, pushSupported, reminderApi, type Reminder } from './reminders';
import { reminderError, reminderTime } from './RemindButton';

/** Profile card: the daily reminder at 11 AM local time, its channels and the opt-out. */
export function ReminderSettings() {
  const { t, i18n } = useTranslation();
  const { isGuest } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reminder'], queryFn: reminderApi.get });
  // Win-back email (migration 097): one email after 3 skipped days. Signed-in players only.
  const wb = useQuery({ queryKey: ['winback'], queryFn: () => rpc('get_winback', {}, z.boolean().nullable()), enabled: !isGuest });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // Links from reminder emails and the end screen land on /profile#reminders.
    if (q.data && window.location.hash === '#reminders') document.getElementById('reminders')?.scrollIntoView({ block: 'center' });
  }, [q.data]);
  const r = q.data;
  if (!r) return null;
  const time = reminderTime(r.hour, i18n.language);
  const canEmail = r.email && !isGuest;
  const run = async (f: () => Promise<Reminder>) => {
    setBusy(true);
    setError(null);
    try {
      qc.setQueryData(['reminder'], await f());
    } catch (e) {
      setError(reminderError(t, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card id="reminders" className="scroll-mt-20" data-testid="reminder-settings">
      <h2 className="mb-2 font-display text-xl">{t('reminder.title')}</h2>
      <p className="text-sm">{r.on ? t('reminder.on', { time }) : t('reminder.off', { time })}</p>
      <ul className="mt-2 space-y-1 text-sm text-[var(--muted)]">
        <li>
          ✉️ {canEmail ? t('reminder.emailOn') : <Link to={`/login?next=${encodeURIComponent('/profile#reminders')}`} className="underline">{t('reminder.signIn', { time })}</Link>}
        </li>
        {pushSupported() && (
          <li data-testid="reminder-push-state">
            🔔 {pushPermission() === 'denied' ? t('reminder.denied') : r.push > 0 ? t('reminder.pushOn', { count: r.push }) : t('reminder.pushOff')}
          </li>
        )}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        {r.on ? (
          <Button variant="outline" onClick={() => void run(disableReminders)} disabled={busy} data-testid="reminder-off">
            {t('reminder.turnOff')}
          </Button>
        ) : (
          canEmail && (
            <Button onClick={() => void run(() => reminderApi.set(true))} disabled={busy} data-testid="reminder-email-on">
              {t('reminder.button')}
            </Button>
          )
        )}
        {pushSupported() && pushPermission() !== 'denied' && (r.push === 0 || Notification.permission !== 'granted') && (
          <Button variant={canEmail ? 'outline' : 'primary'} onClick={() => void run(enablePush)} disabled={busy} data-testid="reminder-push-on">
            {t('reminder.pushButton')}
          </Button>
        )}
      </div>
      {!isGuest && wb.data != null && (
        <label className="mt-3 flex items-center gap-2 text-sm" data-testid="winback-toggle">
          <input
            type="checkbox"
            checked={wb.data}
            disabled={busy}
            onChange={(e) => {
              const on = e.target.checked;
              setBusy(true);
              rpc('set_winback', { p_on: on }, z.boolean())
                .then((v) => qc.setQueryData(['winback'], v), () => setError(t('reminder.failed')))
                .finally(() => setBusy(false));
            }}
          />
          {t('winback.toggle')}
        </label>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">
          {error}
        </p>
      )}
    </Card>
  );
}
