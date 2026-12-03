import { Link, Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api, type DayData } from '@/services/api';
import { Badge, Button, Card, ErrorBox, PageSpinner, RETIRED_URL } from '@/components/ui';
import { formatDate } from '@/utils/format';
import { modeLabel, usePlayGate } from '@/features/challenges/shared';
import { dateEligibility } from '@/lib/engine/progression';
import { placeLabel } from '@/features/daily/label';

type DaySlot = DayData['slots'][number];

/**
 * Display-only block reason for a slot. The server re-checks every rule in start_attempt.
 * Order matches public.slot_block_reason: the cooldown is shown first so players always see when they can play.
 */
export function daySlotReason(d: DayData, i: number, activeId: string | undefined): string | null {
  const s: DaySlot = d.slots[i];
  if (s.attempt) return null;
  const el = dateEligibility(d.date, d.today);
  if (el === 'future') return 'not_yet_available';
  if (el === 'expired') return 'expired';
  if (d.cooldown_until && new Date(d.cooldown_until).getTime() > Date.now()) return 'cooldown_active';
  if (activeId) return 'other_attempt_in_progress';
  return null;
}

/** One archive date: its daily puzzle, the personal result and whether it can still be played. */
export function DayDetail({ date, onBack }: { date: string; onBack?: () => void }) {
  const { t, i18n } = useTranslation();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const q = useQuery({ queryKey: ['day', date], enabled: valid, queryFn: () => api.day(date) });
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });
  const { startDaily, busy, error } = usePlayGate();
  if (!valid) return <ErrorBox error={new Error('not_found')} />;
  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  // Days before puzzle #1 belonged to the old three-challenge format and were retired.
  if (d.puzzle_no != null && d.puzzle_no < 1) return <Navigate to={RETIRED_URL} replace />;
  const el = dateEligibility(d.date, d.today);
  const activeId = home.data?.active_attempt?.id;
  return (
    <div className="space-y-5" data-testid="day-detail">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {onBack ? (
            <button type="button" onClick={onBack} className="text-sm text-[var(--muted)] hover:text-[var(--text)]" data-testid="day-back">
              <span className="inline-block rtl:rotate-180">‹</span> {t('archive.title')}
            </button>
          ) : (
            <Link to="/archive" className="text-sm text-[var(--muted)] hover:text-[var(--text)]">
              <span className="inline-block rtl:rotate-180">‹</span> {t('archive.title')}
            </Link>
          )}
          <h2 className="font-display text-2xl">{formatDate(d.date, i18n.language, { dateStyle: 'full' })}</h2>
        </div>
        {el === 'expired' && <Badge>{t('archive.blocked.expired')}</Badge>}
        {el === 'recoverable' && <Badge tone="accent">{t('archive.legend.available')}</Badge>}
      </header>
      {!d.published || d.slots.length === 0 ? (
        <p className="text-[var(--muted)]">{t('archive.noSchedule')}</p>
      ) : (
        <div className="grid gap-3">
          {d.slots.map((s, i) => {
            const at = s.attempt;
            const reason = daySlotReason(d, i, activeId);
            return (
              <Card key={s.slot} className="flex flex-col gap-2 p-4" data-testid={`day-slot-${s.slot}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{(s.puzzle_no ?? d.puzzle_no) ? `#${s.puzzle_no ?? d.puzzle_no}` : t('home.challengeN', { n: s.slot })}</span>
                  {at && <Badge tone={at.status === 'won' ? 'good' : at.status === 'lost' ? 'bad' : 'warn'}>{t(`home.status.${at.status}`)}</Badge>}
                </div>
                {/* get_day sends puzzle_no and the mystery flag for the day, not per slot. */}
                <p className="font-display text-lg">
                  {(s.mystery ?? d.due?.mystery) ? placeLabel(t, { ...s, mystery: true }, !!at && at.status !== 'in_progress') : modeLabel(t, s.mode, s.continent)}
                </p>
                <p className="text-xs text-[var(--muted)]">
                  {t('common.countries', { count: s.initial_count })} · {t('common.rounds', { count: s.round_count })}
                </p>
                {at?.score != null && <p className="text-sm">{t('common.points', { count: at.score })}</p>}
                {at?.is_recovery && <Badge tone="warn">{t('game.recovery')}</Badge>}
                <div className="mt-auto pt-1">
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
                    <p className="text-xs text-[var(--muted)]">{t(`archive.blocked.${reason}`, { defaultValue: reason })}</p>
                  ) : (
                    <Button size="sm" onClick={() => void startDaily(s.challenge_id)} disabled={!!busy} data-testid={`start-${s.slot}`}>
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
        <p role="alert" className="text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
}

export default function DayPage() {
  const { date = '' } = useParams();
  return (
    <div className="cz-fade">
      <Card>
        <DayDetail date={date} />
      </Card>
    </div>
  );
}
