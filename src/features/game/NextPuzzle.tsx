import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { useNow } from '@/hooks/useNow';
import { formatDuration, nextMidnight } from '@/utils/format';

/** "Next puzzle in 7:12:05": the player's local midnight, when the next daily set opens. */
export function NextPuzzle({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const home = useQuery({ queryKey: ['home'], queryFn: api.home, staleTime: 60_000 });
  const now = useNow(1000);
  const h = home.data;
  if (!h) return null;
  return (
    <p className={className} data-testid="next-puzzle-results">
      {t('outcome.nextIn')} <span className="cz-num text-[var(--text)]">{formatDuration(Math.max(0, nextMidnight(h.today, h.timezone) - now), i18n.language)}</span>
    </p>
  );
}
