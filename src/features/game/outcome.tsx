import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, type AttemptView } from '@/services/api';
import { accuracy } from '@/lib/engine/scoring';
import { countryName } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { Button } from '@/components/ui';
import { formatDuration } from '@/utils/format';
import { modeLabel, usePlayGate } from '@/features/challenges/shared';
import { sfx } from '@/lib/audio';
import { ShareButton } from './ShareButton';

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
 * game on the same continent, otherwise the Continents picker in the lobby (World is on cooldown).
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
  if (a.kind === 'continent' && a.continent) {
    return { label: t('outcome.playAgainContinent', { mode: modeLabel(t, a.mode, a.continent) }), run: () => void gate.startContinent(a.continent!), busy: !!gate.busy, error: gate.error, ready: true };
  }
  if (!fresh) return { label: t('common.loading'), run: () => undefined, busy: false, error: gate.error, ready: false };
  if (next && !next.block_reason && !cooldown) {
    return { label: `${t('outcome.nextChallenge')} · ${t('home.challengeN', { n: next.slot })}`, run: () => void gate.startDaily(next.challenge_id), busy: !!gate.busy, error: gate.error, ready: true };
  }
  return { label: t('outcome.playContinents'), run: () => nav('/?play=continents'), busy: false, error: gate.error, ready: true };
}

const CONFETTI = ['var(--primary)', 'var(--gold)', 'var(--res-incorrect)', '#4cc9f0', '#f72585', '#ffd166'];

/**
 * The dedicated end-of-game screen (win or loss). Shown instead of the ordinary round modal when the
 * submitted round ends the game. Everything shown comes from the server's attempt.
 */
export function GameOutcome({ a, onDetails, onHome, onPlayAnother }: { a: AttemptView; onDetails: () => void; onHome: () => void; onPlayAnother: (run: () => void) => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const won = a.status === 'won';
  const s = gameStats(a);
  const another = usePlayAnother(a);
  const hidden = a.hidden_country_id;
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
    [t('outcome.mistakes'), String(s.mistakes), 'outcome-mistakes'],
    [t('outcome.score'), `${s.score}/${s.max}`, 'outcome-score'],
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
          'cz-pop relative w-full max-w-lg overflow-hidden rounded-[2rem] bg-[var(--panel-solid)] px-5 pb-6 pt-7 text-center shadow-[0_40px_120px_-30px_rgba(5,15,25,0.7)] ring-4 sm:px-8',
          won ? 'ring-[var(--gold)]' : 'ring-[var(--danger)]/60',
        )}
      >
        <div aria-hidden className={clsx('pointer-events-none absolute inset-x-0 -top-24 mx-auto h-56 w-[120%] -translate-x-[8%] rounded-full blur-3xl', won ? 'bg-[var(--gold)]/35' : 'bg-[var(--danger)]/20')} />
        <p className="relative text-xs font-bold uppercase tracking-[0.2em] text-[var(--muted)]">{modeLabel(t, a.mode, a.continent)}</p>
        <h2 id="outcome-title" className={clsx('cz-stamp relative mt-1 font-display text-6xl sm:text-7xl', won ? 'text-[var(--gold)]' : 'text-[var(--danger)]')} data-testid="outcome-title">
          {won ? t('outcome.win') : t('outcome.loss')}
        </h2>
        <p className="relative mt-2 text-sm text-[var(--muted)]" data-testid="outcome-reason">
          {t(endReasonKey(a), { country: a.final_country_id ? countryName(a.final_country_id, lang) : '' })}
        </p>

        {hidden && (
          <div className="relative mt-5" data-testid="outcome-hidden">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('outcome.hiddenWas')}</p>
            <div className="mt-2 flex flex-col items-center gap-2">
              <Flag id={hidden} size={112} className="rounded-md shadow-[0_10px_30px_-10px_rgba(0,0,0,0.5)]" eager />
              <p className="font-game text-3xl font-black leading-tight" data-testid="outcome-country">
                {countryName(hidden, lang)}
              </p>
            </div>
          </div>
        )}

        <div className="relative mt-5">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('outcome.accuracy')}</p>
          <p className={clsx('cz-num text-7xl leading-none sm:text-8xl', won ? 'text-[var(--primary)]' : 'text-[var(--text)]')} data-testid="outcome-accuracy">
            {s.accuracy}
            <span className="text-2xl text-[var(--muted)]">%</span>
          </p>
        </div>

        <dl className="relative mt-5 grid grid-cols-4 gap-1 rounded-2xl bg-[var(--chip)] p-3">
          {statItems.map(([k, v, id]) => (
            <div key={id}>
              <dt className="text-[11px] font-semibold text-[var(--muted)]">{k}</dt>
              <dd className="cz-num text-xl sm:text-2xl" data-testid={id}>
                {v}
              </dd>
            </div>
          ))}
        </dl>

        <div className="relative mt-6 grid gap-2">
          <ShareButton a={a} autoFocus />
          <Button size="lg" variant="secondary" onClick={() => onPlayAnother(another.run)} disabled={another.busy || !another.ready} data-testid="outcome-play-another">
            {another.busy ? <span className="cz-spinner" aria-hidden /> : null}
            {another.label || t('outcome.playContinents')}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onDetails} data-testid="outcome-details">
              {t('outcome.details')}
            </Button>
            <Button variant="outline" onClick={onHome} data-testid="outcome-home">
              {t('outcome.home')}
            </Button>
          </div>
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
