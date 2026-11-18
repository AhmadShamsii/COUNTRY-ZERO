import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useAuth } from '@/features/auth/AuthProvider';
import { api, type HomeData } from '@/services/api';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { useHowToPlay } from '@/components/HowToPlay';
import { track } from '@/lib/analytics';
import { Countdown, modeLabel, useStartChallenge } from '@/features/challenges/shared';
import { formatDate } from '@/utils/format';

export default function HomePage() {
  const { session, loading } = useAuth();
  useEffect(() => {
    track('landing_viewed', { signed_in: !!session });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (loading) return <PageSpinner />;
  return session ? <PlayerHome /> : <Landing />;
}

function Hero({ children }: { children?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#14263f] via-[#0f1c2e] to-[#2a1612] px-6 py-12 sm:px-12">
      <div aria-hidden className="pointer-events-none absolute -end-16 -top-16 h-72 w-72 rounded-full bg-[var(--coral)]/20 blur-3xl" />
      <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-[var(--coral)]">{t('home.kicker')}</p>
      <h1 className="max-w-2xl font-display text-4xl font-extrabold leading-tight sm:text-6xl">{t('home.headline')}</h1>
      <p className="mt-4 max-w-xl text-[var(--muted)]">{t('home.intro')}</p>
      {children}
    </section>
  );
}

function Landing() {
  const { t } = useTranslation();
  const howto = useHowToPlay();
  return (
    <div className="space-y-10 cz-fade">
      <Hero>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/register">
            <Button size="lg">{t('nav.register')}</Button>
          </Link>
          <Link to="/login">
            <Button size="lg" variant="secondary">
              {t('nav.login')}
            </Button>
          </Link>
          <Button size="lg" variant="ghost" onClick={howto.open}>
            {t('nav.howToPlay')}
          </Button>
        </div>
        <p className="mt-4 text-sm text-[var(--muted)]">{t('home.signInToPlay')}</p>
      </Hero>
      <div className="grid gap-4 md:grid-cols-3">
        {(['Map', 'Daily', 'Fair'] as const).map((k) => (
          <Card key={k}>
            <h2 className="font-display text-lg font-bold">{t(`home.feature${k}`)}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t(`home.feature${k}Body`)}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}

function PlayerHome() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['home'], queryFn: api.home, refetchOnWindowFocus: true });
  const { start, busy, error } = useStartChallenge();
  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const h = q.data;
  const resumeId = h.active_attempt?.id;
  const next = h.next;
  const allDone = h.today_slots.length > 0 && h.today_slots.every((s) => s.attempt_status && s.attempt_status !== 'in_progress');

  return (
    <div className="space-y-8 cz-fade">
      <Hero>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          {resumeId ? (
            <Link to={`/play/${resumeId}`}>
              <Button size="lg" data-testid="resume-btn">
                {t('home.resume')}
              </Button>
            </Link>
          ) : h.cooldown_until ? (
            <div className="rounded-2xl border border-[var(--gold)]/30 bg-[var(--gold)]/10 px-4 py-3" role="status" data-testid="cooldown">
              <p className="font-bold text-[var(--gold)]">{t('home.cooldownTitle')}</p>
              <p className="text-sm">
                {t('home.cooldownBody')}{' '}
                <Countdown until={h.cooldown_until} serverNow={h.server_now} onDone={() => void qc.invalidateQueries({ queryKey: ['home'] })} />
              </p>
            </div>
          ) : next && !next.block_reason ? (
            <Button size="lg" onClick={() => start(next.challenge_id)} disabled={!!busy} data-testid="play-daily">
              {t('home.playDaily')} · {t('home.challengeN', { n: next.slot })}
            </Button>
          ) : null}
          <Link to="/archive">
            <Button size="lg" variant="secondary">
              {t('home.viewArchive')}
            </Button>
          </Link>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-[#ff8fa6]">
            {error}
          </p>
        )}
      </Hero>
      <section aria-labelledby="today-h">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="today-h" className="font-display text-xl font-bold">
            {t('home.todaysSet')}
          </h2>
          <span className="text-sm text-[var(--muted)]">{formatDate(h.today, i18n.language, { dateStyle: 'full' })}</span>
        </div>
        {h.today_slots.length === 0 ? (
          <Card>
            <p className="text-[var(--muted)]">{t('home.noChallengesToday')}</p>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {h.today_slots.map((s) => (
              <SlotCard key={s.slot} s={s} onStart={() => start(s.challenge_id)} busy={busy === s.challenge_id} />
            ))}
          </div>
        )}
        {allDone && <p className="mt-4 text-sm text-[var(--muted)]">{t('home.allDoneToday')}</p>}
      </section>
    </div>
  );
}

type Slot = HomeData['today_slots'][number];
export function SlotCard({ s, onStart, busy }: { s: Slot; onStart: () => void; busy?: boolean }) {
  const { t } = useTranslation();
  const status = s.attempt_status ?? (s.block_reason && s.block_reason !== 'resume' ? 'locked' : 'available');
  const tone = status === 'won' ? 'good' : status === 'lost' ? 'bad' : status === 'in_progress' ? 'warn' : status === 'locked' ? 'neutral' : 'accent';
  return (
    <Card className={clsx('flex flex-col gap-3', status === 'locked' && 'opacity-70')} data-testid={`slot-${s.slot}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('home.challengeN', { n: s.slot })}</span>
        <Badge tone={tone}>{t(`home.status.${status}`)}</Badge>
      </div>
      <p className="font-display text-2xl font-extrabold">{modeLabel(t, s.mode, s.continent)}</p>
      <p className="text-sm text-[var(--muted)]">
        {t('common.countries', { count: s.initial_count })} · {t('common.rounds', { count: s.round_count })}
      </p>
      {s.score != null && <p className="text-sm">{t('common.points', { count: s.score })}</p>}
      <div className="mt-auto">
        {s.attempt_status === 'in_progress' && s.attempt_id ? (
          <Link to={`/play/${s.attempt_id}`}>
            <Button size="sm">{t('archive.resume')}</Button>
          </Link>
        ) : s.attempt_id && s.attempt_status ? (
          <Link to={`/results/${s.attempt_id}`}>
            <Button size="sm" variant="secondary">
              {t('archive.viewResult')}
            </Button>
          </Link>
        ) : !s.block_reason ? (
          <Button size="sm" onClick={onStart} disabled={busy}>
            {t('archive.start')}
          </Button>
        ) : (
          <p className="text-xs text-[var(--muted)]">{t(`archive.blocked.${s.block_reason}`, { defaultValue: s.block_reason })}</p>
        )}
      </div>
    </Card>
  );
}
