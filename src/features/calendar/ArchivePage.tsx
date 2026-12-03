import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, type CalendarData } from '@/services/api';
import { addDays, dateEligibility, monthGrid } from '@/lib/engine/progression';
import { Card, ErrorBox, PageSpinner } from '@/components/ui';
import { track } from '@/lib/analytics';

type DayStatus = 'completed' | 'attempted' | 'missed' | 'available' | 'expired' | 'future' | 'none';

export function dayStatus(date: string, today: string, day: CalendarData['days'][number] | undefined): DayStatus {
  if (!day || day.challenge_count === 0) return 'none';
  const el = dateEligibility(date, today);
  if (el === 'future') return 'future';
  const finished = day.attempts.filter((a) => a.status !== 'in_progress').length;
  if (finished >= day.challenge_count) return 'completed';
  if (day.attempts.length > 0) return el === 'expired' ? 'expired' : 'attempted';
  return el === 'expired' ? 'missed' : 'available';
}

const TONE: Record<DayStatus, string> = {
  completed: 'bg-[var(--teal)]/25 border-[var(--teal)]/50',
  attempted: 'bg-[var(--gold)]/20 border-[var(--gold)]/50',
  missed: 'bg-[var(--danger)]/15 border-[var(--danger)]/30',
  available: 'bg-[var(--primary)]/20 border-[var(--primary)]/60',
  expired: 'bg-[var(--chip)] border-fg/10 opacity-60',
  future: 'bg-transparent border-fg/5 opacity-40',
  none: 'bg-transparent border-transparent opacity-40',
};

/** The archive calendar. With onPick, days are buttons (used inside the archive modal); otherwise links. */
export function ArchiveCalendar({ onPick }: { onPick?: (date: string) => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [cursor, setCursor] = useState<{ y: number; m: number } | null>(null);
  const homeQ = useQuery({ queryKey: ['home'], queryFn: api.home });
  useEffect(() => track('archive_opened'), []);
  const today = homeQ.data?.today;
  const ym = cursor ?? (today ? { y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) } : null);
  const days = useMemo(() => (ym ? monthGrid(ym.y, ym.m) : []), [ym?.y, ym?.m]); // eslint-disable-line react-hooks/exhaustive-deps
  const calQ = useQuery({ queryKey: ['calendar', ym?.y, ym?.m], enabled: !!ym, queryFn: () => api.calendar(days[0], days[days.length - 1]) });

  if (homeQ.isLoading || !ym) return homeQ.error ? <ErrorBox error={homeQ.error} onRetry={() => homeQ.refetch()} /> : <PageSpinner />;
  const byDate = new Map((calQ.data?.days ?? []).map((d) => [d.date, d]));
  const first = new Date(`${days[0]}T00:00:00Z`);
  // Monday-first grid offset.
  const offset = (first.getUTCDay() + 6) % 7;
  const monthName = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i))));
  const shift = (d: number) => {
    const m = ym.m + d;
    setCursor({ y: ym.y + Math.floor((m - 1) / 12), m: ((m - 1 + 12) % 12) + 1 });
  };
  const windowStart = today ? addDays(today, -6) : '';

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-4 flex items-center justify-between">
          <button type="button" className="rounded-lg px-3 py-1.5 hover:bg-fg/10" onClick={() => shift(-1)} aria-label={t('archive.prevMonth')}>
            <span className="rtl:rotate-180 inline-block">‹</span>
          </button>
          <h2 className="font-display text-xl capitalize" aria-live="polite">
            {monthName}
          </h2>
          <button type="button" className="rounded-lg px-3 py-1.5 hover:bg-fg/10" onClick={() => shift(1)} aria-label={t('archive.nextMonth')}>
            <span className="rtl:rotate-180 inline-block">›</span>
          </button>
        </div>
        {calQ.error ? (
          <ErrorBox error={calQ.error} onRetry={() => calQ.refetch()} />
        ) : (
          <div className="mx-auto grid max-w-xl grid-cols-7 gap-1.5 sm:gap-2" role="grid" aria-busy={calQ.isLoading} data-testid="calendar">
            {weekdays.map((w) => (
              <div key={w} className="pb-1 text-center text-xs font-semibold text-[var(--muted)]" role="columnheader">
                {w}
              </div>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <div key={`pad${i}`} />
            ))}
            {days.map((d) => {
              const st = today ? dayStatus(d, today, byDate.get(d)) : 'none';
              const isToday = d === today;
              const info = byDate.get(d);
              const label = `${info?.puzzle_no ? `#${info.puzzle_no} · ` : ''}${new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))}${st !== 'none' && st !== 'future' ? ` — ${t(`archive.legend.${st}`)}` : ''}`;
              const body = (
                <>
                  <span className="text-sm font-bold tabular-nums">{Number(d.slice(8))}</span>
                  {info && info.challenge_count > 0 && (
                    <span className="mt-1 flex gap-0.5" aria-hidden>
                      {Array.from({ length: info.challenge_count }, (_, i) => {
                        const at = info.attempts.find((x) => x.slot === i + 1);
                        return <span key={i} className={clsx('h-1.5 w-1.5 rounded-full', at?.status === 'won' ? 'bg-[var(--teal)]' : at?.status === 'lost' ? 'bg-[var(--danger)]' : at ? 'bg-[var(--gold)]' : 'bg-fg/30')} />;
                      })}
                    </span>
                  )}
                </>
              );
              const cls = clsx('flex aspect-square flex-col items-center justify-center rounded-xl border transition', TONE[st], isToday && 'ring-2 ring-[var(--primary)]', d < windowStart && 'saturate-50');
              return st === 'none' || st === 'future' ? (
                <div key={d} className={cls} role="gridcell" aria-label={label}>
                  {body}
                </div>
              ) : onPick ? (
                <button type="button" key={d} onClick={() => onPick(d)} className={clsx(cls, 'hover:brightness-125')} role="gridcell" aria-label={label} data-testid={`day-${d}`} data-status={st}>
                  {body}
                </button>
              ) : (
                <Link key={d} to={`/archive/${d}`} className={clsx(cls, 'hover:brightness-125')} role="gridcell" aria-label={label} data-testid={`day-${d}`} data-status={st}>
                  {body}
                </Link>
              );
            })}
          </div>
        )}
        <ul className="mt-5 flex flex-wrap gap-3 text-xs text-[var(--muted)]">
          {(['completed', 'attempted', 'available', 'missed', 'expired'] as const).map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <span className={clsx('inline-block h-3 w-3 rounded border', TONE[k])} aria-hidden />
              {t(`archive.legend.${k}`)}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded ring-2 ring-[var(--primary)]" aria-hidden />
            {t('archive.legend.today')}
          </li>
        </ul>
      </div>
      <p className="text-xs text-[var(--muted)]">{t('archive.recoveryNote')}</p>
    </div>
  );
}

export default function ArchivePage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6 cz-fade">
      <header>
        <h1 className="font-display text-3xl">{t('archive.title')}</h1>
        <p className="mt-1 text-[var(--muted)]">{t('archive.subtitle')}</p>
      </header>
      <Card>
        <ArchiveCalendar />
      </Card>
    </div>
  );
}
