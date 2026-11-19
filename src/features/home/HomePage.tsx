import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useAuth } from '@/features/auth/AuthProvider';
import { api, type HomeData } from '@/services/api';
import { Button } from '@/components/ui';
import { useHowToPlay } from '@/components/HowToPlay';
import { track } from '@/lib/analytics';
import { Countdown, usePlayGate } from '@/features/challenges/shared';
import { STARTING_POINTS } from '@/lib/engine/scoring';
import { AboutDialog, ArchiveDialog, ContinentDialog, FeedbackDialog } from './LobbyDialogs';

const LobbyMap = lazy(() => import('./LobbyMap').then((m) => ({ default: m.LobbyMap })));

type Modal = null | 'archive' | 'continents' | 'about' | 'feedback' | 'contact';

/** The lobby: headline, the four main actions, an explorable world map and the footer. */
export default function HomePage() {
  const { t } = useTranslation();
  const { session, isGuest, claimedCount, ensureSession } = useAuth();
  const qc = useQueryClient();
  const howto = useHowToPlay();
  const gate = usePlayGate();
  const [modal, setModal] = useState<Modal>(null);
  const homeQ = useQuery({ queryKey: ['home'], queryFn: api.home, enabled: !!session, refetchOnWindowFocus: true });
  const h = homeQ.data;

  useEffect(() => {
    track('landing_viewed', { signed_in: !!session && !isGuest });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    <div className="flex min-h-[calc(100dvh-5rem)] flex-col gap-6 cz-fade" data-testid="lobby">
      <div className="grid flex-1 items-stretch gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className="flex flex-col justify-center py-4 lg:py-10">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-[var(--coral)]">{t('home.kicker')}</p>
          <h1 className="font-display text-4xl font-extrabold leading-[1.05] sm:text-5xl xl:text-6xl" data-testid="lobby-headline">
            {t('lobby.headline')}
          </h1>
          <p className="mt-4 max-w-lg text-[var(--muted)]">{t('lobby.body', { world: h?.budgets.world ?? STARTING_POINTS.world })}</p>

          <DailyStatus h={h} onDone={() => void qc.invalidateQueries({ queryKey: ['home'] })} />

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {h?.active_attempt ? (
              <Link to={`/play/${h.active_attempt.id}`} className="sm:col-span-2">
                <Button size="lg" className="w-full" data-testid="resume-btn">
                  {t('home.resume')} · {t('home.challengeN', { n: h.active_attempt.slot })}
                </Button>
              </Link>
            ) : (
              <Button
                size="lg"
                className="sm:col-span-2"
                onClick={() => void playDaily()}
                disabled={!!gate.busy || !!h?.cooldown_until}
                data-testid="play-daily"
              >
                {gate.busy ? <span className="cz-spinner" aria-hidden /> : <span aria-hidden>🌐</span>}
                {t('lobby.playDaily')}
                {h?.next && !h.cooldown_until && <span className="opacity-70">· {t('home.challengeN', { n: h.next.slot })}</span>}
              </Button>
            )}
            <Button size="lg" variant="secondary" onClick={() => setModal('continents')} data-testid="play-continents">
              <span aria-hidden>🧭</span> {t('lobby.playContinents')}
            </Button>
            <Button size="lg" variant="secondary" onClick={() => setModal('archive')} data-testid="open-archive">
              <span aria-hidden>🗓️</span> {t('home.viewArchive')}
            </Button>
            <Button size="lg" variant="ghost" className="sm:col-span-2" onClick={() => howto.open()} data-testid="open-howto">
              <span aria-hidden>?</span> {t('nav.howToPlay')}
            </Button>
          </div>
          {gate.error && !modal && (
            <p role="alert" className="mt-3 text-sm text-[#ff8fa6]">
              {gate.error}
            </p>
          )}
          {claimedCount != null && claimedCount > 0 && (
            <p role="status" className="mt-3 text-sm text-[var(--teal)]">
              {t('guest.claimed', { count: claimedCount })}
            </p>
          )}
        </section>
        <section aria-label={t('lobby.mapLabel')} className="h-[52vh] min-h-[320px] lg:h-auto">
          <Suspense fallback={<div className="h-full rounded-3xl border border-white/10 bg-[var(--ocean)]" />}>
            <LobbyMap />
          </Suspense>
        </section>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4 text-sm text-[var(--muted)]" data-testid="lobby-footer">
        <nav aria-label={t('footer.label')} className="flex flex-wrap gap-x-4 gap-y-2">
          <FooterButton onClick={() => setModal('about')}>{t('footer.about')}</FooterButton>
          <FooterButton onClick={() => howto.open('rules')}>{t('footer.rules')}</FooterButton>
          <FooterButton onClick={() => howto.open('scoring')}>{t('footer.scoring')}</FooterButton>
          <Link to="/leaderboard" className="hover:text-[var(--text)]">
            {t('nav.leaderboard')}
          </Link>
          <FooterButton onClick={() => setModal('feedback')}>{t('footer.feedback')}</FooterButton>
          <FooterButton onClick={() => setModal('contact')}>{t('footer.contact')}</FooterButton>
        </nav>
        <p className="text-xs">{t('footer.data')}</p>
      </footer>

      <ArchiveDialog open={modal === 'archive'} onOpenChange={(o) => setModal(o ? 'archive' : null)} />
      <ContinentDialog open={modal === 'continents'} onOpenChange={(o) => setModal(o ? 'continents' : null)} />
      <AboutDialog open={modal === 'about'} onOpenChange={(o) => setModal(o ? 'about' : null)} />
      <FeedbackDialog open={modal === 'feedback' || modal === 'contact'} kind={modal === 'contact' ? 'contact' : 'feedback'} onOpenChange={(o) => !o && setModal(null)} />
    </div>
  );
}

function FooterButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="hover:text-[var(--text)]">
      {children}
    </button>
  );
}

/** Today's three World challenges as a compact progress strip, plus the cooldown when one is running. */
function DailyStatus({ h, onDone }: { h: HomeData | undefined; onDone: () => void }) {
  const { t } = useTranslation();
  if (!h) return null;
  return (
    <div className="mt-6 space-y-3">
      {h.today_slots.length > 0 && (
        <ol className="flex gap-2" aria-label={t('home.todaysSet')} data-testid="today-strip">
          {h.today_slots.map((s) => {
            const st = s.attempt_status ?? (s.block_reason && s.block_reason !== 'resume' ? 'locked' : 'available');
            return (
              <li
                key={s.slot}
                data-testid={`slot-${s.slot}`}
                data-status={st}
                className={clsx(
                  'flex flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs',
                  st === 'won' && 'border-[var(--teal)]/50 bg-[var(--teal)]/10',
                  st === 'lost' && 'border-[var(--danger)]/50 bg-[var(--danger)]/10',
                  st === 'in_progress' && 'border-[var(--gold)]/50 bg-[var(--gold)]/10',
                  st === 'available' && 'border-[var(--coral)]/60 bg-[var(--coral)]/10',
                  st === 'locked' && 'border-white/10 opacity-60',
                )}
              >
                <span className="font-bold">{t('home.challengeN', { n: s.slot })}</span>
                <span>
                  {st === 'locked' ? '🔒 ' : ''}
                  {t(`home.status.${st}`)}
                  {s.score != null ? ` · ${s.score}` : ''}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {h.cooldown_until && !h.active_attempt && (
        <div className="rounded-2xl border border-[var(--gold)]/30 bg-[var(--gold)]/10 px-4 py-3" role="status" data-testid="cooldown">
          <p className="font-bold text-[var(--gold)]">{t('home.cooldownTitle')}</p>
          <p className="text-sm">
            {t('home.cooldownBody')} <Countdown until={h.cooldown_until} serverNow={h.server_now} onDone={onDone} />
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">{t('lobby.cooldownContinents')}</p>
        </div>
      )}
    </div>
  );
}
