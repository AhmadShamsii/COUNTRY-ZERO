import { useEffect } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { track } from '@/lib/analytics';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { Button, buttonClass, Card, ErrorBox, PageSpinner, RETIRED_URL } from '@/components/ui';
import { squares } from '@/features/game/shareCard';
import { modeLabel, usePlayGate } from './shared';

/**
 * Public landing for a shared link (/c/<share id>, or an old /c/<challenge uuid>). Anyone can play
 * it with one tap: a guest session is created on the spot, no login. Shows only non-secret data.
 */
export default function ChallengeLinkPage() {
  const { challengeId: id = '' } = useParams();
  const { t } = useTranslation();
  const gate = usePlayGate();
  const q = useQuery({ queryKey: ['share-public', id], queryFn: () => api.sharePublic(id) });
  useEffect(() => {
    document.title = 'Kliminate: can you beat this?';
    track('share_link_opened', { share_id: id.slice(0, 40) });
  }, [id]);
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data)
    return (
      <Card className="mx-auto max-w-lg text-center">
        <p>{t('errors.not_published')}</p>
        <Link to="/" className={buttonClass('primary', 'lg', 'mt-5')}>
          {t('link.playToday')}
        </Link>
      </Card>
    );
  if ('retired' in q.data) return <Navigate to={RETIRED_URL} replace />;
  const c = q.data;
  const s = c.sharer;
  const mode = modeLabel(t, c.mode, c.continent);
  const head = c.kind === 'daily' && c.puzzle_no ? `Kliminate #${c.puzzle_no} · ${mode}` : `Kliminate · ${mode}`;
  const who = s?.name || t('link.friend');
  const teaser = !s
    ? t('link.teaserNoScore', { rounds: c.round_count })
    : s.status === 'won'
      ? t('link.teaserScore', { who, score: s.score, max: s.starting_points })
      : t('link.teaserRounds', { who, round: s.rounds_played, rounds: c.round_count });
  const busy = gate.busy === id;
  return (
    <div className="mx-auto max-w-lg cz-fade" data-testid="challenge-link">
      <section className="relative overflow-hidden rounded-[2rem] bg-[var(--panel-solid)] px-5 py-8 text-center ring-1 ring-fg/10 sm:px-8">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-28 mx-auto h-64 w-[110%] rounded-full bg-[var(--primary)]/20 blur-3xl" />
        <p className="relative text-xs font-bold uppercase tracking-[0.18em] text-[var(--muted)]">{head}</p>
        <h1 className="relative mt-3 font-display text-3xl leading-tight sm:text-4xl" data-testid="link-teaser">
          {teaser}
        </h1>
        {s && (
          <p className="relative mt-4 text-2xl tracking-wider" aria-label={t('link.gridLabel')} data-testid="link-grid">
            {squares(s.strip, c.round_count, s.status === 'lost')}
          </p>
        )}
        <p className="relative mt-3 text-sm text-[var(--muted)]">
          {t('common.countries', { count: c.initial_count })} · {t('common.rounds', { count: c.round_count })}
        </p>
        <Button size="xl" className="relative mt-7 w-full" onClick={() => void gate.startLink(id)} disabled={busy} autoFocus data-testid="play-link">
          {busy && <span className="cz-spinner" aria-hidden />}
          {t('link.play')}
        </Button>
        <p className="relative mt-3 text-xs text-[var(--muted)]">{t('link.noLogin')}</p>
        {gate.error && (
          <div role="alert" className="relative mt-4 space-y-3 text-sm font-semibold text-[var(--danger)]">
            <p>{gate.error}</p>
            <Link to="/" className={buttonClass('outline', 'md')}>
              {t('link.playToday')}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
