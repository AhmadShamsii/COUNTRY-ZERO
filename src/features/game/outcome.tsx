import { useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { atlasPath } from '@/features/atlas/atlasData';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, type AttemptView } from '@/services/api';
import { accuracy } from '@/lib/engine/scoring';
import { countryName } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { Button } from '@/components/ui';
import { formatDuration } from '@/utils/format';
import { linkPlayOf, modeLabel, usePlayGate } from '@/features/challenges/shared';
import { sfx } from '@/lib/audio';
import { trackOnce } from '@/lib/analytics';
import { ShareButton, SharePicture } from './ShareButton';
import { LossLines, TomorrowTeaser, WeeklyRecap } from './ResultExtras';
import { SavePrompt } from '@/features/auth/SavePrompt';
import { FriendCompare, useFriendResult, useRematch } from './FriendCompare';
import { RemindButton } from '@/features/reminders/RemindButton';
import { InstallPrompt, noteDailyFinished } from '@/features/pwa/install';
import { roundStrip } from './shareCard';

/**
 * Game statistics, derived only from the server's stored attempt (the same numbers on the outcome
 * screen, the results page and the share card).
 */
export function gameStats(a: AttemptView) {
  const mistakes = a.missed_count + a.incorrect_count;
  return {
    score: a.score ?? 0,
    max: a.starting_points,
    rounds: a.history.length,
    roundCount: a.round_count,
    mistakes,
    correct: a.correct_count,
    accuracy: Math.round(accuracy(a.correct_count, a.missed_count, a.incorrect_count) * 100),
    ms: a.completion_ms,
  };
}

/** Why the game ended, as a translation key (uses the server's end_reason when present). */
export function endReasonKey(a: AttemptView): string {
  if (a.status === 'won') return 'outcome.reason.won';
  const r = a.end_reason ?? (a.mistakes_remaining === 0 ? 'out_of_points' : 'wrong_final_country');
  return r === 'out_of_points' ? 'outcome.reason.outOfPoints' : r === 'wrong_final_country' ? 'outcome.reason.wrongFinal' : 'outcome.reason.lost';
}

/**
 * "Play another challenge": the next World challenge of the day when one is open, otherwise another
 * the archive of the last 7 days (unlimited Continents play was removed).
 */
export function usePlayAnother(a: AttemptView | null) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const gate = usePlayGate();
  const qc = useQueryClient();
  // The game that just ended changed what is unlocked: always ask the server again.
  const home = useQuery({ queryKey: ['home'], queryFn: api.home, enabled: !!a, staleTime: 0 });
  const finishedId = a && a.status !== 'in_progress' ? a.id : null;
  useEffect(() => {
    if (finishedId) void qc.invalidateQueries({ queryKey: ['home'] });
  }, [finishedId, qc]);
  const next = home.data?.next;
  const cooldown = home.data?.cooldown_until;
  if (!a) return { label: '', run: () => undefined, busy: false, error: null as string | null, ready: false };
  const fresh = !home.isFetching && !!home.data;
  if (!fresh) return { label: t('common.loading'), run: () => undefined, busy: false, error: gate.error, ready: false };
  if (next && !next.block_reason && !cooldown) {
    return { label: `${t('outcome.nextChallenge')}${next.puzzle_no ? ` · #${next.puzzle_no}` : ''}`, run: () => void gate.startDaily(next.challenge_id), busy: !!gate.busy, error: gate.error, ready: true };
  }
  return { label: t('home.viewArchive'), run: () => nav('/?play=archive'), busy: false, error: gate.error, ready: true };
}

const CONFETTI = ['var(--primary)', 'var(--gold)', 'var(--res-incorrect)', '#4cc9f0', '#f72585', '#ffd166'];

/**
 * The dedicated end-of-game screen (win or loss). Shown instead of the ordinary round modal when the
 * submitted round ends the game. Everything shown comes from the server's attempt.
 */
export function GameOutcome({ a, onDetails, onHome, onPlayAnother }: { a: AttemptView; onDetails: () => void; onHome: () => void; onPlayAnother: (run: () => void) => void }) {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const lang = i18n.language;
  const won = a.status === 'won';
  const s = gameStats(a);
  const another = usePlayAnother(a);
  const hidden = a.hidden_country_id;
  const shareInfo = useQuery({ queryKey: ['share', a.id], queryFn: () => api.shareAttempt(a.id), staleTime: 60_000, retry: 1 });
  const beat = a.kind === 'daily' ? shareInfo.data?.beat_pct : undefined;
  const rematch = useRematch(a);
  // The comparison already shows both scores, so the stats row gives way to keep the card on one screen.
  const friend = useFriendResult(a);
  useEffect(() => {
    if (a.kind === 'daily' && a.status !== 'in_progress') noteDailyFinished(a.id);
    if (a.status !== 'in_progress')
      trackOnce(`fin:${a.id}`, 'game_finished', { kind: a.kind, mode: a.mode, status: a.status, score: a.score ?? 0, rounds: a.history.length, from_link: !!linkPlayOf(a.id) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finished attempt
  }, [a.id, a.kind, a.status]);
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        dx: (Math.random() - 0.5) * 240,
        rot: 360 + Math.random() * 720,
        color: CONFETTI[i % CONFETTI.length],
      })),
    [],
  );
  useEffect(() => {
    sfx(won ? 'win' : 'lose');
  }, [won]);

  const statItems: [string, string, string][] = [
    [t('outcome.rounds'), `${s.rounds}/${s.roundCount}`, 'outcome-rounds'],
    [t('outcome.score'), `${s.score}/${s.max}`, 'outcome-score'],
    [t('outcome.accuracy'), `${s.accuracy}%`, 'outcome-accuracy'],
    [t('outcome.time'), s.ms != null ? formatDuration(s.ms, lang) : '—', 'outcome-time'],
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="outcome-title"
      className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-[var(--overlay)] p-3 backdrop-blur-md"
      data-testid="game-outcome"
      data-outcome={won ? 'win' : 'loss'}
    >
      {won && (
        <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
          {pieces.map((p, i) => (
            <span
              key={i}
              className="cz-confetti"
              style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, ['--dx' as string]: `${p.dx}px`, ['--rot' as string]: `${p.rot}deg` }}
            />
          ))}
        </div>
      )}
      <div
        className={clsx(
          'cz-pop relative my-auto w-full max-w-md overflow-hidden rounded-[1.75rem] bg-[var(--panel-solid)] px-4 pb-4 pt-5 text-center sm:pb-5 sm:pt-6 shadow-[0_40px_120px_-30px_rgba(5,15,25,0.7)] ring-4 sm:px-8',
          won ? 'ring-[var(--gold)]' : 'ring-fg/15',
        )}
      >
        <div aria-hidden className={clsx('pointer-events-none absolute inset-x-0 -top-24 mx-auto h-56 w-[120%] -translate-x-[8%] rounded-full blur-3xl', won ? 'bg-[var(--gold)]/35' : 'bg-[var(--primary)]/15')} />
        <p className="relative text-xs font-bold uppercase tracking-[0.2em] text-[var(--muted)]">{modeLabel(t, a.mode, a.continent)}</p>
        <h2 id="outcome-title" className={clsx('cz-stamp relative mt-1 font-display', won ? 'text-5xl text-[var(--gold)] sm:text-6xl' : 'text-3xl text-[var(--text)] sm:text-4xl')} data-testid="outcome-title">
          {won ? t('outcome.win') : t('outcome.reached', { round: a.history.length, rounds: a.round_count })}
        </h2>
        {won && beat != null && (
          <p className="relative mt-1 font-game text-base font-extrabold sm:text-lg text-[var(--primary)]" data-testid="outcome-beat">
            {t('outcome.beat', { pct: beat })}
          </p>
        )}
        <p className="relative mt-2 text-xl tracking-wider sm:text-2xl" aria-label={t('link.gridLabel')} data-testid="outcome-grid">
          {roundStrip(a)}
        </p>
        {won ? (
          <p className="relative mt-1 text-sm text-[var(--muted)]" data-testid="outcome-reason">
            {t(endReasonKey(a))}
          </p>
        ) : (
          <LossLines a={a} beat={beat} />
        )}

        {hidden && (
          <div className="relative mt-3 flex items-center justify-center gap-3 rounded-2xl bg-[var(--chip)] px-3 py-2" data-testid="outcome-hidden">
            <Flag id={hidden} size={56} className="rounded shadow-[0_6px_18px_-8px_rgba(0,0,0,0.5)]" eager />
            <div className="text-start">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('outcome.hiddenWas')}</p>
              <p className="font-game text-xl font-black leading-tight sm:text-2xl" data-testid="outcome-country">
                {countryName(hidden, lang)}
              </p>
              <Link to={atlasPath(hidden)} className="text-sm font-bold text-[var(--primary)] underline-offset-2 hover:underline" data-testid="learn-hidden">
                {t('atlas.learnAbout', { name: countryName(hidden, lang) })} →
              </Link>
            </div>
          </div>
        )}

        <FriendCompare a={a} />

        {!friend && (
          <dl className="relative mt-3 grid grid-cols-4 gap-1 rounded-2xl bg-[var(--chip)] px-2 py-2">
            {statItems.map(([k, v, id]) => (
              <div key={id}>
                <dt className="text-[11px] font-semibold text-[var(--muted)]">{k}</dt>
                <dd className="cz-num text-lg sm:text-xl" data-testid={id}>
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {a.kind === 'daily' && <WeeklyRecap a={a} streak={shareInfo.data?.streak ?? 0} />}
        <SavePrompt won={won} streak={a.kind === 'daily' ? (shareInfo.data?.streak ?? 0) : 0} />

        <div className="relative mt-4 grid gap-2">
          {/* After a loss, replaying the same puzzle as practice comes first (Ahmad 2026-12-16); never saved or counted. */}
          {!won && (
            <Button size="lg" variant="secondary" onClick={() => onPlayAnother(() => nav(`/practice/${a.id}`))} data-testid="outcome-practice">
              <span aria-hidden>↻</span> {t('practice.button')}
            </Button>
          )}
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <ShareButton a={a} autoFocus size="lg" label={rematch?.label} prefix={rematch?.prefix} />
            <SharePicture a={a} className="h-full" />
          </div>
          {/* After a loss the next game comes first (Ahmad 2026-12-16: a big archive button so they play again). */}
          {!won && (
            <Button size="lg" onClick={() => onPlayAnother(another.run)} disabled={another.busy || !another.ready} data-testid="outcome-play-another">
              {another.busy ? <span className="cz-spinner" aria-hidden /> : <span aria-hidden>🗓️</span>}
              {another.label || t('home.viewArchive')}
            </Button>
          )}
          {/* Tomorrow's puzzle and the reminder, a reason to come back (Ahmad 2026-12-16). */}
          {a.kind === 'daily' && (
            <>
              <TomorrowTeaser />
              <RemindButton className="text-sm" noTomorrow />
            </>
          )}
          {won && (
            <Button variant="secondary" onClick={() => onPlayAnother(another.run)} disabled={another.busy || !another.ready} data-testid="outcome-play-another">
              {another.busy ? <span className="cz-spinner" aria-hidden /> : null}
              {another.label || t('home.viewArchive')}
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onDetails} data-testid="outcome-details">
              {t('outcome.details')}
            </Button>
            <Button variant="outline" onClick={onHome} data-testid="outcome-home">
              {t('outcome.home')}
            </Button>
          </div>
          {a.kind === 'daily' && <InstallPrompt />}
          {another.error && (
            <p role="alert" className="text-sm font-semibold text-[var(--danger)]">
              {another.error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
