import { memo, useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { useGameStore } from '@/store/gameStore';
import { BY_ID, countryName, matchesQuery, normalizeSearch } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { useDebounced } from '@/hooks/useDebounced';

/**
 * "Remaining Countries": only the countries still in play, in two columns with flags.
 * Eliminated countries leave the list. Search matches names in every language and aliases.
 */
export function RemainingList({ onSelected }: { onSelected?: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const active = useGameStore((s) => s.active);
  const selectedCount = useGameStore((s) => s.selected.size);
  const [query, setQuery] = useState('');
  const q = useDeferredValue(normalizeSearch(useDebounced(query, 120)));

  const ids = useMemo(() => {
    const collator = new Intl.Collator(lang, { sensitivity: 'base' });
    return [...active].sort((x, y) => collator.compare(countryName(x, lang), countryName(y, lang)));
  }, [active, lang]);
  const shown = q ? ids.filter((id) => { const c = BY_ID.get(id); return !!c && matchesQuery(c, q); }) : ids;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="country-list">
      <div className="space-y-2 border-b border-fg/10 p-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-game text-sm font-extrabold uppercase tracking-wider">{t('game.remainingTitle')}</h2>
          <span className="text-xs text-[var(--muted)] tabular-nums">
            {selectedCount > 0 && <span className="me-2 text-[var(--primary)]">{t('game.selected', { count: selectedCount })}</span>}
            {ids.length}
          </span>
        </div>
        <label className="relative block">
          <span className="sr-only">{t('game.searchPlaceholder')}</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('game.searchPlaceholder')}
            className="w-full rounded-lg border border-fg/10 bg-[var(--input)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none"
            data-testid="country-search"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      </div>
      {q && !shown.length ? (
        <p className="p-4 text-sm text-[var(--muted)]" role="status">
          {t('game.noResults', { query })}
        </p>
      ) : (
        <ul className="cz-scroll relative grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-1 overflow-y-auto overscroll-contain p-2" style={{ touchAction: 'pan-y' }} aria-label={t('game.remainingTitle')}>
          {shown.map((id) => (
            <li key={id}>
              <Row id={id} lang={lang} focusOnSelect={!!q} onSelected={onSelected} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const Row = memo(function Row({ id, lang, focusOnSelect, onSelected }: { id: string; lang: string; focusOnSelect: boolean; onSelected?: () => void }) {
  const { t } = useTranslation();
  const selected = useGameStore((s) => s.selected.has(id));
  const canPlay = useGameStore((s) => s.phase === 'playing');
  const name = countryName(id, lang);
  const onClick = () => {
    const s = useGameStore.getState();
    s.toggle(id);
    if (focusOnSelect) s.focus(id);
    onSelected?.();
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      aria-disabled={!canPlay}
      title={name}
      data-country={id}
      data-state={selected ? 'selected' : 'active'}
      className={clsx(
        'relative flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-xs transition-colors sm:text-sm',
        selected ? 'bg-[var(--primary)]/20 text-[var(--text)] font-semibold ring-2 ring-[var(--primary)]' : 'text-[var(--text)] hover:bg-fg/10',
      )}
    >
      <Flag id={id} size={20} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {selected && <span className="sr-only">{t('game.selectedTag')}</span>}
    </button>
  );
});
