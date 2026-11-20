import { useTranslation } from 'react-i18next';
import { PLAYABLE } from '@/features/countries/registry';
import { continentStartingPoints, WORLD_STARTING_POINTS } from '@/lib/engine/scoring';

export const CONTINENT_ORDER = ['africa', 'americas', 'asia_oceania', 'europe'] as const;

/** Starting points per continent, from the same playable registry the server counts (server is authoritative). */
export function continentPointsFromRegistry(): Record<string, number> {
  return Object.fromEntries(CONTINENT_ORDER.map((c) => [c, continentStartingPoints(PLAYABLE.filter((x) => x.continent === c).length)]));
}

/**
 * "How scoring works": starting points, what each decision costs, and the objective.
 * Shown in How to Play, the Continents picker and the in-game scoring help.
 */
export function ScoringGuide({ compact = false, highlight }: { compact?: boolean; highlight?: string }) {
  const { t } = useTranslation();
  const cont = continentPointsFromRegistry();
  return (
    <section className="space-y-3" aria-labelledby="scoring-title" data-testid="scoring-guide">
      {!compact && (
        <h3 id="scoring-title" className="font-game text-lg font-extrabold text-[var(--text)]">
          {t('scoring.title')}
        </h3>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-2xl bg-[var(--chip)] p-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('scoring.startT')}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="cz-num text-3xl text-[var(--primary)]" data-testid="scoring-world">
              {WORLD_STARTING_POINTS}
            </span>
            <span className="text-sm font-semibold">{t('scoring.world')}</span>
          </p>
        </div>
        <div className="rounded-2xl bg-[var(--chip)] p-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('modes.continent')}</p>
          <p className="mt-1 text-sm">{t('scoring.continents')}</p>
          <ul className="mt-2 flex flex-wrap gap-1.5 text-xs" data-testid="scoring-continents">
            {CONTINENT_ORDER.map((c) => (
              <li
                key={c}
                data-continent={c}
                className={`rounded-full px-2 py-0.5 ring-1 ${highlight === c ? 'bg-[var(--primary)] text-[var(--primary-ink)] ring-transparent' : 'bg-[var(--panel-solid)] ring-fg/15'}`}
              >
                {t(`modes.${c}`)} <strong className="cz-num">{cont[c]}</strong>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="rounded-2xl bg-[var(--chip)] p-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('scoring.roundT')}</p>
        <ul className="mt-2 space-y-1.5 text-sm">
          <Row tone="good" value="0" label={t('scoring.correct')} />
          <Row tone="bad" value="−1" label={t('scoring.missed')} />
          <Row tone="bad" value="−1" label={t('scoring.wrong')} />
        </ul>
      </div>
      <div className="rounded-2xl bg-[var(--chip)] p-3 text-sm">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('scoring.goalT')}</p>
        <ul className="mt-1.5 list-disc space-y-0.5 ps-5">
          <li>{t('scoring.goal1')}</li>
          <li>{t('scoring.goal2')}</li>
          <li>{t('scoring.goal3')}</li>
        </ul>
        <p className="mt-2 font-game font-extrabold text-[var(--teal)]">{t('scoring.noTime')}</p>
      </div>
    </section>
  );
}

function Row({ tone, value, label }: { tone: 'good' | 'bad'; value: string; label: string }) {
  return (
    <li className="flex items-center gap-3">
      <span
        className={`cz-num grid h-7 w-10 shrink-0 place-items-center rounded-lg text-sm ${tone === 'good' ? 'bg-[var(--teal)]/15 text-[var(--teal)]' : 'bg-[var(--danger)]/15 text-[var(--danger)]'}`}
        aria-hidden
      >
        {value}
      </span>
      <span>
        {label}
        <span className="sr-only"> ({value === '0' ? 'no deduction' : 'minus one point'})</span>
      </span>
    </li>
  );
}
