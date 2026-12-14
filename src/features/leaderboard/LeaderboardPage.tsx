import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useLeaderboardOpen } from './useLeaderboardOpen';
import { Flag } from '@/components/Flag';
import { Avatar } from '@/features/avatars/Avatar';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import * as Tabs from '@radix-ui/react-tabs';
import clsx from 'clsx';
import { api } from '@/services/api';
import { addDays } from '@/lib/engine/progression';
import { Card, ErrorBox, PageSpinner } from '@/components/ui';
import { formatDate } from '@/utils/format';

export default function LeaderboardPage() {
  const { t, i18n } = useTranslation();
  const open = useLeaderboardOpen();
  // Only boards with 10 players are shown (Ahmad 2026-12-14, was 20): Weekly once the week has 10, Daily once today has 10.
  // The server returns the top 10 only; the player's own rank is shown under the list.
  const kinds = (['daily', 'weekly'] as const).filter((k) => open[k]);
  const [picked, setKind] = useState<'daily' | 'weekly'>('daily');
  const kind = open[picked] ? picked : (kinds[0] ?? 'weekly');
  const [offset, setOffset] = useState(0);
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });
  const today = home.data?.today;
  const date = today ? addDays(today, kind === 'daily' ? offset : offset * 7) : null;
  const q = useQuery({ queryKey: ['leaderboard', kind, date], enabled: !!date && open.any, queryFn: () => api.leaderboard(kind, date!) });
  if (home.isLoading || open.isLoading) return <PageSpinner />;
  if (!open.any) return <Navigate to="/" replace />;
  if (home.error) return <ErrorBox error={home.error} onRetry={() => home.refetch()} />;
  const lb = q.data;
  const range = lb ? (lb.from === lb.to ? formatDate(lb.from, i18n.language) : `${formatDate(lb.from, i18n.language)} – ${formatDate(lb.to, i18n.language)}`) : '';
  return (
    <div className="space-y-6 cz-fade">
      <h1 className="font-display text-3xl">{t('leaderboard.title')}</h1>
      <Tabs.Root value={kind} onValueChange={(v) => { setKind(v as 'daily' | 'weekly'); setOffset(0); }}>
        <Tabs.List className="inline-flex rounded-xl bg-fg/5 p-1" aria-label={t('leaderboard.title')}>
          {kinds.map((k) => (
            <Tabs.Trigger key={k} value={k} className="rounded-lg px-4 py-1.5 text-sm data-[state=active]:bg-[var(--primary)] data-[state=active]:font-bold data-[state=active]:text-[var(--primary-ink)]">
              {t(`leaderboard.${k}`)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </Tabs.Root>
      <Card>
        <div className="mb-4 flex items-center justify-between gap-2">
          <button type="button" className="rounded-lg px-3 py-1 hover:bg-fg/10" onClick={() => setOffset((o) => o - 1)} aria-label="Previous">
            <span className="inline-block rtl:rotate-180">‹</span>
          </button>
          <p className="text-sm font-semibold">{range}</p>
          <button type="button" className="rounded-lg px-3 py-1 hover:bg-fg/10 disabled:opacity-30" onClick={() => setOffset((o) => o + 1)} disabled={offset >= 0} aria-label="Next">
            <span className="inline-block rtl:rotate-180">›</span>
          </button>
        </div>
        {q.isLoading ? (
          <PageSpinner />
        ) : q.error ? (
          <ErrorBox error={q.error} onRetry={() => q.refetch()} />
        ) : lb?.locked || !lb?.rows.length ? (
          <p className="py-8 text-center text-[var(--muted)]">{t('leaderboard.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="leaderboard">
              <thead>
                <tr className="text-start text-xs uppercase tracking-wider text-[var(--muted)]">
                  <th scope="col" className="py-2 text-start">{t('leaderboard.rank')}</th>
                  <th scope="col" className="py-2 text-start">{t('leaderboard.player')}</th>
                  <th scope="col" className="py-2 text-end">{t('leaderboard.wins')}</th>
                  <th scope="col" className="py-2 text-end">{t('leaderboard.accuracy')}</th>
                  <th scope="col" className="py-2 text-end">{t('leaderboard.played')}</th>
                </tr>
              </thead>
              <tbody>
                {lb.rows.map((r) => (
                  <tr key={r.player_id} className={clsx('border-t border-fg/5', r.is_me && 'bg-[var(--primary)]/10 font-bold')}>
                    <td className="py-2 tabular-nums">{r.rank}</td>
                    <td className="py-2">
                      <Link to={r.is_me ? '/profile' : `/player/${r.player_id}`} className="inline-flex items-center gap-1.5 hover:underline" data-testid="leaderboard-player">
                        <Avatar id={r.avatar} size={24} className="shrink-0" />
                        {r.country && <Flag id={r.country} size={16} />}
                        {r.display_name}
                      </Link>{' '}
                      {r.is_me && <span className="text-xs text-[var(--primary)]">({t('leaderboard.you')})</span>}
                    </td>
                    <td className="py-2 text-end tabular-nums">{r.wins}</td>
                    <td className="py-2 text-end tabular-nums">{r.accuracy}%</td>
                    <td className="py-2 text-end tabular-nums">{r.played}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {lb?.me && <p className="mt-4 text-sm">{t('leaderboard.yourRank', { rank: lb.me.rank })}</p>}
      </Card>
      <p className="text-xs text-[var(--muted)]">{t('leaderboard.note')}</p>
    </div>
  );
}
