import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { formatDate } from '@/utils/format';
import { modeLabel } from './shared';

/** Public landing for a shared challenge link. Shows only non-secret metadata. */
export default function ChallengeLinkPage() {
  const { challengeId = '' } = useParams();
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const q = useQuery({ queryKey: ['challenge-public', challengeId], queryFn: () => api.challengePublic(challengeId) });
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data)
    return (
      <Card>
        <p>{t('errors.not_published')}</p>
      </Card>
    );
  const c = q.data;
  return (
    <Card className="mx-auto max-w-lg cz-fade">
      <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
        {formatDate(c.schedule_date, i18n.language)} · {t('home.challengeN', { n: c.slot })}
      </p>
      <h1 className="mt-2 font-display text-3xl font-extrabold">{modeLabel(t, c.mode, c.continent)}</h1>
      <p className="mt-1 text-[var(--muted)]">
        {t('common.countries', { count: c.initial_count })} · {t('common.rounds', { count: c.round_count })}
      </p>
      <div className="mt-6">
        {session ? (
          <Link to={`/archive/${c.schedule_date}`}>
            <Button>{t('results.viewDay')}</Button>
          </Link>
        ) : (
          <Link to={`/login?next=${encodeURIComponent(`/archive/${c.schedule_date}`)}`}>
            <Button>{t('nav.login')}</Button>
          </Link>
        )}
      </div>
    </Card>
  );
}
