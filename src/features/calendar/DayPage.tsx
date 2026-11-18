import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { formatDate } from '@/utils/format';
import { modeLabel, useStartChallenge } from '@/features/challenges/shared';
import { dateEligibility } from '@/lib/engine/progression';

export default function DayPage() {
  const { date = '' } = useParams();
  const { t, i18n } = useTranslation();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const q = useQuery({ queryKey: ['day', date], enabled: valid, queryFn: () => api.day(date) });
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });
  const { start, busy, error } = useStartChallenge();
  if (!valid) return <ErrorBox error={new Error('not_found')} />;
  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const el = dateEligibility(d.date, d.today);
  // Block reasons are computed server-side per slot on the home screen for today only; derive the rest here for display.
  // The server re-checks every rule in start_attempt.
  const activeId = home.data?.active_attempt?.id;
  return (
    <div className="space-y-6 cz-fade">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/archive" className="text-sm text-[var(--muted)] hover:text-[var(--text)]">
            ‹ {t('archive.title')}
          </Link>
          <h1 className="font-display text-3xl font-extrabold">{formatDate(d.date, i18n.language, { dateStyle: 'full' })}</h1>
        </div>
        {el === 'expired' && <Badge>{t('archive.blocked.expired')}</Badge>}
        {(el === 'recoverable') && <Badge tone="accent">{t('archive.legend.available')}</Badge>}
      </header>
      {!d.published || d.slots.length === 0 ? (
        <Card>
          <p className="text-[var(--muted)]">{t('archive.noSchedule')}</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {d.slots.map((s, i) => {
            const at = s.attempt;
            const prev = i > 0 ? d.slots[i - 1].attempt : null;
            const locked = i > 0 && !(prev && prev.status !== 'in_progress');
            const reason = at
              ? null
              : el === 'future'
                ? 'not_yet_available'
                : el === 'expired'
                  ? 'expired'
                  : locked
                    ? 'locked'
                    : activeId
                      ? 'other_attempt_in_progress'
                      : d.cooldown_until
                        ? 'cooldown_active'
                        : null;
            return (
              <Card key={s.slot} className="flex flex-col gap-3" data-testid={`day-slot-${s.slot}`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('home.challengeN', { n: s.slot })}</span>
                  {at && <Badge tone={at.status === 'won' ? 'good' : at.status === 'lost' ? 'bad' : 'warn'}>{t(`home.status.${at.status}`)}</Badge>}
                </div>
                <p className="font-display text-2xl font-extrabold">{modeLabel(t, s.mode, s.continent)}</p>
                <p className="text-sm text-[var(--muted)]">
                  {t('common.countries', { count: s.initial_count })} · {t('common.rounds', { count: s.round_count })}
                </p>
                {at?.score != null && <p className="text-sm">{t('common.points', { count: at.score })}</p>}
                {at?.is_recovery && <Badge tone="warn">{t('game.recovery')}</Badge>}
                <div className="mt-auto">
                  {at?.status === 'in_progress' ? (
                    <Link to={`/play/${at.id}`}>
                      <Button size="sm">{t('archive.resume')}</Button>
                    </Link>
                  ) : at ? (
                    <Link to={`/results/${at.id}`}>
                      <Button size="sm" variant="secondary">
                        {t('archive.viewResult')}
                      </Button>
                    </Link>
                  ) : reason ? (
                    <p className="text-xs text-[var(--muted)]">{t(`archive.blocked.${reason}`)}</p>
                  ) : (
                    <Button size="sm" onClick={() => start(s.challenge_id)} disabled={!!busy} data-testid={`start-${s.slot}`}>
                      {t('archive.start')}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-[#ff8fa6]">
          {error}
        </p>
      )}
      <p className="text-xs text-[var(--muted)]">{t('archive.recoveryNote')}</p>
    </div>
  );
}
