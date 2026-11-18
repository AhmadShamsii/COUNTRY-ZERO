import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { countryName, flagEmoji, BY_ID } from '@/features/countries/registry';
import { localized } from '@/utils/format';
import { Button } from '@/components/ui';

function List({ ids, tone, label }: { ids: string[]; tone: string; label: string }) {
  const { t, i18n } = useTranslation();
  const sorted = [...ids].sort((a, b) => countryName(a, i18n.language).localeCompare(countryName(b, i18n.language), i18n.language));
  return (
    <div>
      <h3 className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: tone }}>
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: tone }} aria-hidden />
        {label} <span className="tabular-nums">({ids.length})</span>
      </h3>
      {sorted.length ? (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {sorted.map((id) => (
            <li key={id} className="rounded-md bg-white/5 px-2 py-0.5">
              <span aria-hidden>{flagEmoji(BY_ID.get(id)?.iso2 ?? null)} </span>
              {countryName(id, i18n.language)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-[var(--muted)]">{t('game.review.none')}</p>
      )}
    </div>
  );
}

export function ReviewPanel({ onContinue }: { onContinue: () => void }) {
  const { t, i18n } = useTranslation();
  const o = useGameStore((s) => s.lastOutcome);
  const a = useGameStore((s) => s.attempt);
  if (!o || !a) return null;
  const h = a.history.find((x) => x.round_no === o.round_no);
  const finished = a.status !== 'in_progress';
  const perfect = o.points_lost === 0;
  return (
    <section className="cz-pop flex max-h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[var(--panel-solid)] shadow-2xl" aria-labelledby="review-title" data-testid="review">
      <header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <h2 id="review-title" className="font-display text-lg font-bold">
          {t('game.review.title', { n: o.round_no })}
        </h2>
        <span className={`font-bold tabular-nums ${perfect ? 'text-[var(--teal)]' : 'text-[#ff8fa6]'}`} data-testid="points-lost">
          {perfect ? t('game.review.perfect') : t('game.review.pointsLost', { count: o.points_lost })}
        </span>
      </header>
      <div className="cz-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <p className="text-sm text-[var(--muted)]">{t('game.review.eliminatedNow', { count: o.correct.length + o.missed.length })}</p>
        <List ids={o.correct} tone="#2ec4b6" label={t('game.review.correct')} />
        <List ids={o.missed} tone="#f6c445" label={t('game.review.missed')} />
        <List ids={o.incorrect} tone="#ef476f" label={t('game.review.incorrect')} />
        {h?.explanation && <p className="rounded-lg bg-white/5 p-3 text-sm">{localized(h.explanation_i18n, h.explanation, i18n.language)}</p>}
        {h?.source_name && (
          <p className="text-xs text-[var(--muted)]">
            {t('game.review.source')}:{' '}
            {h.source_url ? (
              <a href={h.source_url} target="_blank" rel="noreferrer noopener" className="underline">
                {h.source_name}
              </a>
            ) : (
              h.source_name
            )}
            {h.reference_period ? ` (${h.reference_period})` : ''}
          </p>
        )}
      </div>
      <footer className="border-t border-white/10 p-3">
        <Button className="w-full" onClick={onContinue} autoFocus data-testid="review-continue">
          {finished ? t('game.review.finish') : t('game.review.next')}
        </Button>
      </footer>
    </section>
  );
}
