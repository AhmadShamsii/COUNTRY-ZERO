import { DiscordInvite } from '@/components/DiscordInvite';
import { useLeaderboardOpen } from '@/features/leaderboard/useLeaderboardOpen';
import { dailyLabel } from '@/features/daily/label';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useAuth } from '@/features/auth/AuthProvider';
import { api, type HomeData } from '@/services/api';
import { Button, buttonClass, Dialog } from '@/components/ui';
import { setTutorialStatus, tutorialStatus } from '@/features/tutorial/tutorial';
import { useNow } from '@/hooks/useNow';
import { formatDuration, nextMidnight } from '@/utils/format';
import { useHowToPlay } from '@/components/HowToPlay';
import { track, trafficSource } from '@/lib/analytics';
import { Countdown, usePlayGate } from '@/features/challenges/shared';
import { AboutDialog, ArchiveDialog, FeedbackDialog } from './LobbyDialogs';
import { RemindButton, useTomorrow } from '@/features/reminders/RemindButton';
import { reminderApi } from '@/features/reminders/reminders';

const LobbyMap = lazy(() => import('./LobbyMap').then((m) => ({ default: m.LobbyMap })));

/**
 * The map is a large download, so it starts only after the page has loaded and painted: the hero
 * and Play button never wait for it or compete with it for bandwidth.
 */
function useAfterLoad() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let idle = 0;
    const go = () => {
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
      idle = w.requestIdleCallback ? w.requestIdleCallback(() => setReady(true), { timeout: 1500 }) : window.setTimeout(() => setReady(true), 200);
    };
    let gone = false;
    const start = () => {
      if (gone) return;
      // Fonts first: the hero text is the largest paint, and the map download would slow them down.
      void (document.fonts?.ready ?? Promise.resolve()).then(() => !gone && go());
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => {
      gone = true;
      window.removeEventListener('load', start);
      const w = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (w.cancelIdleCallback) w.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, []);
  return ready;
}

/** Web fonts loaded (or 2.5 s passed), so the headline never swaps font after it shows. */
function useFontsReady() {
  const [ready, setReady] = useState(() => typeof document === 'undefined' || !document.fonts || document.fonts.status === 'loaded');
  useEffect(() => {
    if (ready) return;
    let gone = false;
    const done = () => !gone && setReady(true);
    void document.fonts.ready.then(done);
    const t = window.setTimeout(done, 2500);
    return () => {
      gone = true;
      window.clearTimeout(t);
    };
  }, [ready]);
  return ready;
}

/** True after a few seconds, so a slow request can never keep the home page hidden. */
function useGiveUp(ms: number) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setOver(true), ms);
    return () => window.clearTimeout(t);
  }, [ms]);
  return over;
}

type Modal = null | 'archive' | 'about' | 'feedback' | 'contact';

/** The lobby: headline, the four main actions, an explorable world map and the footer. */
export default function HomePage() {
  const { t } = useTranslation();
  const boards = useLeaderboardOpen();
  const mapReady = useAfterLoad();
  const { session, loading, isGuest, claimedCount, ensureSession } = useAuth();
  const qc = useQueryClient();
  const howto = useHowToPlay();
  const gate = usePlayGate();
  const [params, setParams] = useSearchParams();
  const [retired, setRetired] = useState(() => params.get('retired') === '1');
  const [modal, setModal] = useState<Modal>(() => (params.get('play') === 'archive' ? 'archive' : null));
  useEffect(() => {
    // "View archive" from a results screen lands here with ?play=archive; clean the URL afterwards.
    if (params.get('play') || params.get('retired')) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const homeQ = useQuery({ queryKey: ['home'], queryFn: api.home, enabled: !!session, refetchOnWindowFocus: true });
  const h = homeQ.data;
  const nav = useNavigate();
  // First visit: offer the 30-second practice game. Skipping it opens How to play instead.
  // With a session, only once we know the player has never played: otherwise it flashed on every reload for returning players.
  const [welcome, setWelcome] = useState(() => tutorialStatus() === null);
  const myStats = useQuery({ queryKey: ['my-stats'], queryFn: api.myStats, enabled: !!h, staleTime: 60_000 });
  // Everything Home shows is fetched first, then the page appears in one go instead of piece by piece (Ahmad 2026-12-04).
  const localToday = new Intl.DateTimeFormat('en-CA').format(new Date());
  const pub = useQuery({ queryKey: ['public-today', localToday], queryFn: () => api.publicToday(localToday), enabled: !loading && !session, staleTime: 5 * 60_000 });
  const reminderQ = useQuery({ queryKey: ['reminder'], queryFn: reminderApi.get, enabled: !!session, staleTime: 60_000 });
  const tomorrowQ = useTomorrow(reminderQ.data?.timezone);
  const finished = (h?.today_slots ?? []).filter((s) => s.attempt_id && (s.attempt_status === 'won' || s.attempt_status === 'lost'));
  const accuracyQs = useQueries({ queries: finished.map((s) => ({ queryKey: ['attempt', s.attempt_id], queryFn: () => api.attempt(s.attempt_id!), staleTime: Infinity })) });
  const fontsReady = useFontsReady();
  const gaveUp = useGiveUp(6000);
  const ready =
    gaveUp ||
    (fontsReady &&
      !loading &&
      !homeQ.isLoading &&
      !myStats.isLoading &&
      !pub.isLoading &&
      !reminderQ.isLoading &&
      !tomorrowQ.isLoading &&
      !boards.isLoading &&
      accuracyQs.every((q) => !q.isLoading));
  const played = !!h?.active_attempt || !!h?.today_slots.some((s) => s.attempt_status) || (myStats.data?.played ?? 0) > 0;
  useEffect(() => {
    if (welcome && played) {
      setTutorialStatus('skipped');
      setWelcome(false);
    }
  }, [welcome, played]);
  // A brand-new visitor has no session yet (the guest session is created on Play), so there is no Home data
  // to wait for: show the welcome as soon as auth has settled. With a session, wait for the stats check.
  const firstVisit = ready && welcome && !loading && (!session || (!!h && myStats.isSuccess && !played));
  const skipTutorial = () => {
    setTutorialStatus('skipped');
    setWelcome(false);
  };

  useEffect(() => {
    track('landing_viewed', { signed_in: !!session && !isGuest, source: trafficSource() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playedToday = h?.today_slots.find((s) => s.attempt_status === 'won' || s.attempt_status === 'lost');
  const playDaily = async () => {
    let data = h;
    if (!data) {
      // First visit: create the guest session, then start today's next World challenge.
      try {
        await ensureSession();
        data = await qc.fetchQuery({ queryKey: ['home'], queryFn: api.home });
      } catch {
        return setModal('archive');
      }
    }
    if (!data) return setModal('archive');
    if (data.next && !data.next.block_reason && !data.cooldown_until) return gate.startDaily(data.next.challenge_id);
    setModal('archive');
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="lobby">
      {/* The world map is the backdrop of the lobby; the panel floats over it and never blocks the controls. */}
      <section aria-label={t('lobby.mapLabel')} className="absolute inset-0">
        {mapReady ? (
          <Suspense fallback={<div className="h-full bg-[var(--ocean)]" />}>
            <LobbyMap background />
          </Suspense>
        ) : (
          <div className="h-full bg-[var(--ocean)]" />
        )}
      </section>
      {retired && (
        <button
          type="button"
          onClick={() => setRetired(false)}
          className="absolute inset-x-0 top-3 z-20 mx-auto w-fit max-w-[92%] rounded-xl bg-[var(--panel-solid)] px-4 py-2 text-sm shadow-lg ring-1 ring-fg/10"
          role="status"
          data-testid="retired-notice"
        >
          {t('home.retiredNotice')} <span aria-hidden>✕</span>
        </button>
      )}
      {!ready && (
        <div className="absolute inset-0 z-30 grid place-items-center" role="status" aria-label={t('common.loading')} data-testid="lobby-loading">
          <span className="cz-spinner !h-9 !w-9 !border-[3px]" aria-hidden />
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/70 to-transparent lg:bg-gradient-to-r lg:from-[var(--bg)] lg:via-[var(--bg)]/75 lg:to-transparent rtl:lg:bg-gradient-to-l" aria-hidden />

      <div
        aria-hidden={!ready || undefined}
        className={clsx(
          'pointer-events-none relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-end px-4 pb-3 pt-8 sm:px-6 sm:pb-4 sm:pt-[34vh] lg:justify-center lg:pt-6',
          ready ? 'cz-fade' : 'invisible',
        )}
        data-ready={ready}
      >
        <section className="pointer-events-auto w-full max-w-xl">
          <h1 className="font-display text-[2.1rem] leading-[0.98] min-[400px]:text-[2.4rem] text-[var(--text)] drop-shadow-[0_2px_0_var(--bg)] sm:text-6xl xl:text-7xl" data-testid="lobby-headline">
            <span className="sr-only">Kliminate: </span>
            {t('lobby.headline')}
          </h1>

          <DailyStatus h={h} onDone={() => void qc.invalidateQueries({ queryKey: ['home'] })} onPlay={(id) => void gate.startDaily(id)} />

          <div className="mt-4 grid grid-cols-2 gap-2 sm:mt-6 sm:gap-3">
            {h?.active_attempt ? (
              <Link to={`/play/${h.active_attempt.id}`} className={buttonClass('primary', 'xl', 'col-span-2')} data-testid="resume-btn">
                {t('home.resume')}
                {h.active_attempt.schedule_date === h.today && h.puzzle_no ? ` · #${h.puzzle_no}` : ''}
              </Link>
            ) : playedToday?.attempt_id ? (
              // Today's puzzle is finished: the main button opens its round-by-round result (Ahmad 2026-12-04).
              <Link to={`/results/${playedToday.attempt_id}`} className={buttonClass('primary', 'xl', 'col-span-2')} data-testid="review-today">
                {t('home.reviewToday')}
                {h?.puzzle_no ? <span className="text-base opacity-75">· #{h.puzzle_no}</span> : null}
              </Link>
            ) : (
              <Button
                size="xl"
                className="col-span-2"
                onClick={() => void playDaily()}
                disabled={!!gate.busy || !!h?.cooldown_until}
                data-testid="play-daily"
              >
                {gate.busy ? <span className="cz-spinner" aria-hidden /> : <GlobeIcon />}
                {t('lobby.playDaily')}
                {h?.next && !h.cooldown_until && (h.next.puzzle_no ?? h.puzzle_no) && <span className="text-base opacity-75">· #{h.next.puzzle_no ?? h.puzzle_no}</span>}
              </Button>
            )}
            {h?.active_continent_attempt && !h.active_attempt && (
              <Link to={`/play/${h.active_continent_attempt.id}`} className={buttonClass('secondary', 'lg', 'col-span-2')} data-testid="resume-continent">
                {t('home.resume')} · {t(`modes.${h.active_continent_attempt.continent}`)}
              </Link>
            )}
            <Button size="lg" variant="secondary" className="whitespace-nowrap max-sm:gap-1.5 max-sm:px-2 max-sm:text-[15px]" onClick={() => setModal('archive')} data-testid="open-archive">
              <CalendarIcon /> {t('home.viewArchive')}
            </Button>
            <Button size="lg" variant="secondary" className="whitespace-nowrap max-sm:gap-1.5 max-sm:px-2 max-sm:text-[15px]" onClick={() => howto.open()} data-testid="open-howto">
              <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full ring-2 ring-current text-xs">?</span> {t('nav.howToPlay')}
            </Button>
          </div>
          {!!h?.today_slots.length && !h.active_attempt && h.today_slots.every((s) => s.attempt_status && s.attempt_status !== 'in_progress') && (
            <RemindButton className="mt-3 text-sm" />
          )}
          {gate.error && !modal && (
            <p role="alert" className="mt-3 text-sm font-semibold text-[var(--danger)]">
              {gate.error}
            </p>
          )}
          {claimedCount != null && claimedCount > 0 && (
            <p role="status" className="mt-3 text-sm font-semibold text-[var(--teal)]">
              {t('guest.claimed', { count: claimedCount })}
            </p>
          )}
        </section>

        <footer className="pointer-events-auto mt-3 text-xs text-[var(--muted)] sm:mt-6 sm:text-sm lg:absolute lg:bottom-4 lg:mt-0" data-testid="lobby-footer">
          <nav aria-label={t('footer.label')} className="flex flex-wrap gap-x-3 gap-y-1 sm:gap-x-4">
            <FooterButton onClick={() => setModal('about')}>{t('footer.about')}</FooterButton>
            <FooterButton onClick={() => howto.open('rules')}>{t('footer.rules')}</FooterButton>
            <FooterButton onClick={() => howto.open('scoring')}>{t('footer.scoring')}</FooterButton>
            {boards.any && (
              <Link to="/leaderboard" className="hover:text-[var(--text)]">
                {t('nav.leaderboard')}
              </Link>
            )}
            <FooterButton onClick={() => setModal('feedback')}>{t('footer.feedback')}</FooterButton>
            <FooterButton onClick={() => setModal('contact')}>{t('footer.contact')}</FooterButton>
            <DiscordInvite className="hover:text-[var(--text)]" label={t('discord.footer')} />
            <Link to="/privacy" className="hover:text-[var(--text)]">
              {t('footer.privacy')}
            </Link>
          </nav>
        </footer>
      </div>

      <Dialog open={firstVisit && !modal} onOpenChange={(o) => !o && skipTutorial()} title={t('tutorial.welcomeTitle')} testId="welcome">
        <p className="text-sm leading-relaxed">{t('tutorial.welcomeBody')}</p>
        <div className="mt-5 grid gap-2">
          <Button size="lg" onClick={() => nav('/tutorial')} autoFocus data-testid="start-tutorial">
            {t('tutorial.start')}
          </Button>
          <Button variant="ghost" onClick={skipTutorial} data-testid="skip-tutorial">
            {t('tutorial.skip')}
          </Button>
        </div>
      </Dialog>
      <ArchiveDialog open={modal === 'archive'} onOpenChange={(o) => setModal(o ? 'archive' : null)} />
      <AboutDialog open={modal === 'about'} onOpenChange={(o) => setModal(o ? 'about' : null)} />
      <FeedbackDialog open={modal === 'feedback' || modal === 'contact'} kind={modal === 'contact' ? 'contact' : 'feedback'} onOpenChange={(o) => !o && setModal(null)} />
    </div>
  );
}

const iconProps = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
function GlobeIcon() {
  return (
    <svg {...iconProps} width={26} height={26}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19M12 2.5c2.8 3 2.8 16 0 19M12 2.5c-2.8 3-2.8 16 0 19" />
    </svg>
  );
}
function CalendarIcon() {
  return (
    <svg {...iconProps}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

function FooterButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="hover:text-[var(--text)]">
      {children}
    </button>
  );
}

/** Today's puzzle ("#21 · Africa · Tuesday") as one pill with its status, plus the cooldown when one is running. */
function DailyStatus({ h, onDone, onPlay }: { h: HomeData | undefined; onDone: () => void; onPlay: (challengeId: string) => void }) {
  const { t, i18n } = useTranslation();
  // A visitor without a session yet has no Home data: show today's puzzle from the public endpoint instead.
  const localToday = new Intl.DateTimeFormat('en-CA').format(new Date());
  const pub = useQuery({ queryKey: ['public-today', localToday], queryFn: () => api.publicToday(localToday), enabled: !h, staleTime: 5 * 60_000 });
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: api.myStats, enabled: !!h, staleTime: 60_000 });
  const now = useNow(1000);
  const nextAt = h ? nextMidnight(h.today, h.timezone) : 0;
  // At the player's midnight the server switches to the new set: reload Home so an open tab doesn't keep yesterday's.
  const resetPassed = !!h && now >= nextAt;
  useEffect(() => {
    if (resetPassed) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetPassed]);
  if (!h)
    return pub.data ? (
      <p className="mt-5 inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--panel-solid)] px-3 py-1 font-game text-sm font-extrabold ring-2 ring-[var(--primary)]/60" data-testid="today-due">
        {dailyLabel(t, i18n.language, { ...pub.data.due, puzzle_no: pub.data.puzzle_no, date: pub.data.date })}
      </p>
    ) : null;
  const streak = stats.data?.streak ?? 0;
  return (
    <div className="mt-5 space-y-3">
      {h.today_slots.length === 0 && h.due && (
        <p className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--panel-solid)] px-3 py-1 font-game text-sm font-extrabold ring-2 ring-[var(--primary)]/60" data-testid="today-due">
          {dailyLabel(t, i18n.language, { ...h.due, puzzle_no: h.puzzle_no, date: h.today })}
        </p>
      )}
      {h.today_slots.length > 0 && (
        <ol className="flex flex-wrap gap-2" aria-label={t('home.todaysSet')} data-testid="today-strip">
          {h.today_slots.map((s) => {
            const st = s.attempt_status ?? (s.block_reason && s.block_reason !== 'resume' ? 'locked' : 'available');
            const playable = st === 'available' && !h.active_attempt;
            return (
              <li
                role={playable ? 'button' : undefined}
                tabIndex={playable ? 0 : undefined}
                onClick={playable ? () => onPlay(s.challenge_id) : undefined}
                onKeyDown={playable ? (e) => (e.key === 'Enter' || e.key === ' ') && onPlay(s.challenge_id) : undefined}
                key={s.slot}
                data-testid={`slot-${s.slot}`}
                data-status={st}
                className={clsx(
                  'flex items-center gap-1.5 rounded-full px-3 py-1 font-game text-sm font-extrabold ring-2',
                  st === 'won' && 'bg-[var(--teal)]/15 text-[var(--teal)] ring-[var(--teal)]/40',
                  st === 'lost' && 'bg-[var(--danger)]/12 text-[var(--danger)] ring-[var(--danger)]/35',
                  st === 'in_progress' && 'bg-[var(--gold)]/15 ring-[var(--gold)]/50',
                  st === 'available' && 'bg-[var(--panel-solid)] ring-[var(--primary)]/60',
                  playable && 'cursor-pointer hover:bg-[var(--primary)]/10',
                  st === 'locked' && 'bg-[var(--panel-solid)]/70 text-[var(--muted)] ring-fg/10',
                )}
              >
                <span aria-hidden>{st === 'won' ? '✓' : st === 'lost' ? '✕' : st === 'locked' ? '🔒' : '▶'}</span>
                {/* Home sends the puzzle number and the mystery flag for the day, not per slot (Ahmad 2026-12-04). */}
                <span data-testid="today-label">
                  {dailyLabel(t, i18n.language, { ...s, mystery: s.mystery || !!h.due?.mystery, puzzle_no: s.puzzle_no ?? h.puzzle_no, date: h.today }, !!s.attempt_status && s.attempt_status !== 'in_progress')}
                </span>
                <span className="opacity-80">· {t(`home.status.${st}`)}</span>
                {s.attempt_id && (st === 'won' || st === 'lost') && <SlotAccuracy attemptId={s.attempt_id} />}
              </li>
            );
          })}
        </ol>
      )}
      <p className="text-xs font-semibold text-[var(--muted)] sm:text-sm" data-testid="daily-rules">
        {t('home.dailyRules')}
        {/* While the cooldown runs, its own countdown below is the one that matters: show only that. */}
        {!(h.cooldown_until && !h.active_attempt) && (
          <>
            {' '}· {t('home.nextPuzzle')}{' '}
            <span className="cz-num text-[var(--text)]" data-testid="next-puzzle">{formatDuration(Math.max(0, nextAt - now), i18n.language)}</span>
          </>
        )}
      </p>
      {streak > 0 && (
        <p className="font-game text-sm font-extrabold text-[var(--gold)]" data-testid="streak">
          🔥 {t('home.streak', { count: streak })}
        </p>
      )}
      {h.cooldown_until && !h.active_attempt && (
        <div className="rounded-2xl bg-[var(--panel-solid)]/90 px-4 py-3 ring-2 ring-[var(--gold)]/50" role="status" data-testid="cooldown">
          <p className="font-game font-extrabold">
            {t('home.cooldownTitle')} <span className="cz-num text-[var(--gold)]"><Countdown until={h.cooldown_until} serverNow={h.server_now} onDone={onDone} /></span>
          </p>
          <p className="text-sm text-[var(--muted)]">{t('lobby.cooldownContinents')}</p>
        </div>
      )}
    </div>
  );
}

/** Accuracy of a finished daily game: correct picks out of all picks and misses, as on the leaderboard. */
function SlotAccuracy({ attemptId }: { attemptId: string }) {
  const q = useQuery({ queryKey: ['attempt', attemptId], queryFn: () => api.attempt(attemptId), staleTime: Infinity });
  const a = q.data;
  if (!a) return null;
  const total = a.correct_count + a.missed_count + a.incorrect_count;
  return <span className="opacity-80" data-testid="today-accuracy">· {total ? Math.round((100 * a.correct_count) / total) : 0}%</span>;
}
