import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { localized } from '@/utils/format';
import { Badge } from '@/components/ui';
import { modeLabel } from '@/features/challenges/shared';
import { useMapStatus } from '@/features/map/mapStatus';

export function Hud() {
  const { t, i18n } = useTranslation();
  const a = useGameStore((s) => s.attempt);
  const remaining = useGameStore((s) => s.active.size);
  const phase = useGameStore((s) => s.phase);
  // Hold the question back until the map is on screen (the list alone still works if the map fails).
  const mapLoading = useMapStatus((s) => s.status === 'loading');
  if (!a) return null;
  const cur = a.current;
  const lastHist = a.history[a.history.length - 1];
  const round = phase === 'review' || !cur ? lastHist : cur;
  const statement = round ? localized(round.statement_i18n, round.statement, i18n.language) : '';
  const roundNo = round?.round_no ?? a.round_count;
  const pts = a.mistakes_remaining;
  const ptsTone = pts <= 10 ? 'text-[#ff8fa6]' : pts <= 40 ? 'text-[var(--gold)]' : 'text-[var(--teal)]';
  return (
    <div className="border-b border-white/10 bg-[var(--panel-solid)] px-3 py-2 sm:px-4 sm:py-3" data-testid="hud">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
        <span className="font-bold uppercase tracking-wider text-[var(--text)]" data-testid="round-label">
          {t('game.round', { current: roundNo, total: a.round_count })}
        </span>
        <span>{modeLabel(t, a.mode, a.continent)}</span>
        {round && <Badge>{t(`categories.${round.category_id}`, { defaultValue: round.category_id })}</Badge>}
        {round && <span aria-label={t('game.difficulty', { n: round.difficulty })}>{'●'.repeat(round.difficulty)}<span className="opacity-30">{'●'.repeat(5 - round.difficulty)}</span></span>}
        {a.is_recovery && <Badge tone="warn">{t('game.recovery')}</Badge>}
        <div className="ms-auto flex items-center gap-4">
          <span>
            {t('game.remaining')}: <strong className="tabular-nums text-[var(--text)]" data-testid="remaining">{remaining}</strong>
          </span>
          <span>
            {t('game.pointsLeft')}: <strong className={`tabular-nums text-base ${ptsTone}`} data-testid="points">{pts}</strong>
          </span>
        </div>
      </div>
      <p className="mt-1.5 font-display text-base font-bold leading-snug text-[var(--text)] sm:text-xl" aria-live="polite" data-testid="statement">
        {mapLoading ? (
          <span className="inline-block h-[1.2em] w-2/3 max-w-xl animate-pulse rounded bg-white/10 align-middle" aria-label={t('game.mapLoading')} data-testid="statement-pending" />
        ) : (
          <>
            <span className="sr-only">{t('game.statementLabel')}: </span>
            {statement}
          </>
        )}
      </p>
    </div>
  );
}
