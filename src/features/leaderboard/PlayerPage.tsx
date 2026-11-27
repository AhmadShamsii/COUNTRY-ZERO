import { Link, Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { api } from '@/services/api';
import { Card, ErrorBox, PageSpinner } from '@/components/ui';
import { Flag } from '@/components/Flag';
import { countryName } from '@/features/countries/registry';
import { BadgeArt } from '@/features/achievements/BadgeArt';
import { History, Regions } from '@/features/settings/ProfilePage';

const pct = (won: number, played: number) => (played > 0 ? `${Math.round((100 * won) / played)}%` : '—');

/** Another player's profile, read-only. The server returns no email, timezone, language or game links. */
export default function PlayerPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const q = useQuery({ queryKey: ['player', id], queryFn: () => api.publicProfile(id), enabled: !!id });
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data!;
  if (p.is_me) return <Navigate to="/profile" replace />;
  const featured = p.badges.find((b) => b.id === p.featured) ?? null;
  const cells: [string, string | number, string][] = [
    [t('profile.played'), p.played, 'played'],
    [t('profile.won'), p.won, 'won'],
    [t('profile.winRate'), pct(p.won, p.played), 'win-rate'],
    [t('leaderboard.accuracy'), p.accuracy != null ? `${p.accuracy}%` : '—', 'accuracy'],
    [t('profile.streak'), p.streak, 'streak'],
    [t('profile.worldWins'), p.world_won, 'world-wins'],
    [t('profile.continentWins'), p.continent_won, 'continent-wins'],
    [t('leaderboard.badges'), p.badges.length, 'badges'],
  ];
  return (
    <div className="space-y-6 cz-fade" data-testid="player-page">
      <Link to="/leaderboard" className="text-sm font-semibold text-[var(--primary)] hover:underline">
        ‹ {t('leaderboard.title')}
      </Link>
      <Card className="flex flex-wrap items-center gap-4">
        <div className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-[var(--primary)]/15 ring-2 ring-[var(--primary)]/30">
          {featured ? <BadgeArt id={featured.id} rarity={featured.rarity} size={64} /> : <span className="font-display text-3xl text-[var(--primary)]">{p.display_name.slice(0, 1).toUpperCase()}</span>}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-2xl sm:text-3xl" data-testid="player-name">{p.display_name}</h1>
          {p.country && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm">
              <Flag id={p.country} size={16} /> {countryName(p.country, i18n.language)}
            </p>
          )}
          {featured && (
            <p className="mt-1 text-sm">
              <span className="text-[var(--muted)]">{t('achievements.featured')}: </span>
              <span className="font-semibold">{t(`achievements.items.${featured.id}.name`, { defaultValue: featured.id })}</span>
            </p>
          )}
        </div>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-display text-xl">{t('leaderboard.stats')}</h2>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="player-stats">
            {cells.map(([k, v, key]) => (
              <div key={key}>
                <dt className="text-xs text-[var(--muted)]">{k}</dt>
                <dd className="cz-num text-2xl">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <h2 className="mb-4 font-display text-xl">{t('profile.regions')}</h2>
          <Regions p={p} />
        </Card>
      </div>
      <Card>
        <h2 className="mb-4 font-display text-xl">{t('achievements.title')}</h2>
        {p.badges.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">{t('leaderboard.noBadges')}</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8" data-testid="player-badges">
            {p.badges.map((b) => (
              <li key={b.id} className={clsx('flex flex-col items-center gap-1 rounded-2xl p-2 text-center ring-1 ring-fg/10', p.featured === b.id && 'ring-2 ring-[var(--gold)]')} title={t(`achievements.items.${b.id}.desc`, { defaultValue: '' })}>
                <BadgeArt id={b.id} rarity={b.rarity} size={48} />
                <span className="text-[11px] font-semibold leading-tight">{t(`achievements.items.${b.id}.name`, { defaultValue: b.id })}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <h2 className="mb-4 font-display text-xl">{t('leaderboard.recentGames')}</h2>
        <History p={p} />
      </Card>
    </div>
  );
}
