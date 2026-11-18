import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useGameStore } from '@/store/gameStore';
import { COUNTRIES, CONTINENT_ORDER, countryName, flagEmoji, matchesQuery, normalizeSearch, type Country } from './registry';
import { useDebounced } from '@/hooks/useDebounced';

type Row = { kind: 'header'; key: string; group: string; count: number; total: number } | { kind: 'country'; key: string; c: Country };

interface Props {
  onDisabled: (c: Country) => void;
  /** Called after a row selection (used to close the mobile drawer if desired). */
  onSelected?: (c: Country) => void;
}

export function CountryList({ onDisabled, onSelected }: Props) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 150);
  const q = useDeferredValue(normalizeSearch(debounced));
  const pool = useGameStore((s) => s.pool);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({ disabled: true });
  const scrollRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => {
    const collator = new Intl.Collator(lang, { sensitivity: 'base' });
    const byGroup = new Map<string, Country[]>();
    for (const c of COUNTRIES) {
      if (c.entityType === 'disputed_area' || c.entityType === 'antarctica') continue;
      if (c.playable && pool && !pool.has(c.id)) continue;
      const g = c.playable ? c.continent! : 'disabled';
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g)!.push(c);
    }
    for (const list of byGroup.values()) list.sort((a, b) => collator.compare(countryName(a.id, lang), countryName(b.id, lang)));
    return [...CONTINENT_ORDER, 'disabled'].filter((g) => byGroup.has(g)).map((g) => ({ group: g, items: byGroup.get(g)! }));
  }, [lang, pool]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const { group, items } of groups) {
      const matches = q ? items.filter((c) => matchesQuery(c, q)) : items;
      if (q && !matches.length) continue;
      out.push({ kind: 'header', key: `h-${group}`, group, count: matches.length, total: items.length });
      if (q || !collapsed[group]) for (const c of matches) out.push({ kind: 'country', key: c.id, c });
    }
    return out;
  }, [groups, q, collapsed]);

  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i].kind === 'header' ? 40 : 40),
    overscan: 12,
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [q]);

  const noResults = q && !rows.length;
  const allCollapsed = groups.every((g) => collapsed[g.group]);

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="country-list">
      <div className="flex items-center gap-2 border-b border-white/10 p-3">
        <label className="relative flex-1">
          <span className="sr-only">{t('game.searchPlaceholder')}</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('game.searchPlaceholder')}
            className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--coral)] focus:outline-none"
            data-testid="country-search"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <button
          type="button"
          className="shrink-0 rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
          onClick={() => setCollapsed(allCollapsed ? {} : Object.fromEntries(groups.map((g) => [g.group, true])))}
        >
          {allCollapsed ? t('game.expandAll') : t('game.collapseAll')}
        </button>
      </div>
      {noResults ? (
        <p className="p-4 text-sm text-[var(--muted)]" role="status">
          {t('game.noResults', { query: debounced })}
        </p>
      ) : (
        <div ref={scrollRef} className="cz-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ touchAction: 'pan-y' }}>
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((vi) => {
              const row = rows[vi.index];
              return (
                <div key={row.key} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${vi.start}px)`, height: vi.size }}>
                  {row.kind === 'header' ? (
                    <GroupHeader
                      group={row.group}
                      count={row.count}
                      total={row.total}
                      open={!!q || !collapsed[row.group]}
                      onToggle={() => setCollapsed((c) => ({ ...c, [row.group]: !c[row.group] }))}
                    />
                  ) : (
                    <CountryRow c={row.c} lang={lang} focusOnSelect={!!q} onDisabled={onDisabled} onSelected={onSelected} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const GroupHeader = memo(function GroupHeader({ group, count, total, open, onToggle }: { group: string; count: number; total: number; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const label = group === 'disabled' ? t('map.legend.disabled') : t(`modes.${group}`);
  const remaining = useGameStore((s) => {
    if (group === 'disabled') return null;
    let n = 0;
    for (const id of s.active) if (id && COUNTRY_GROUP.get(id) === group) n++;
    return n;
  });
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex h-full w-full items-center justify-between bg-[var(--panel-strong)] px-3 text-xs font-bold uppercase tracking-wider text-[var(--muted)] hover:text-[var(--text)]"
    >
      <span className="flex items-center gap-2">
        <span className={`inline-block transition-transform ${open ? 'rotate-90' : 'rtl:rotate-180'}`} aria-hidden>
          ▸
        </span>
        {label}
      </span>
      <span className="tabular-nums">{remaining !== null ? `${remaining}/${total}` : count}</span>
    </button>
  );
});

const COUNTRY_GROUP = new Map(COUNTRIES.map((c) => [c.id, c.continent]));

const CountryRow = memo(function CountryRow({
  c,
  lang,
  focusOnSelect,
  onDisabled,
  onSelected,
}: {
  c: Country;
  lang: string;
  focusOnSelect: boolean;
  onDisabled: (c: Country) => void;
  onSelected?: (c: Country) => void;
}) {
  const { t } = useTranslation();
  const selected = useGameStore((s) => s.selected.has(c.id));
  const active = useGameStore((s) => s.active.has(c.id));
  const eliminated = useGameStore((s) => s.eliminated.has(c.id));
  const canPlay = useGameStore((s) => s.phase === 'playing');
  const disabled = !c.playable;
  const name = countryName(c.id, lang);
  const state = disabled ? 'disabled' : eliminated || !active ? 'eliminated' : selected ? 'selected' : 'active';

  const onClick = () => {
    if (disabled) return onDisabled(c);
    if (!active) return;
    const s = useGameStore.getState();
    s.toggle(c.id);
    if (focusOnSelect) s.focus(c.id);
    onSelected?.(c);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={c.playable ? selected : undefined}
      // Non-playable entities stay clickable: they open an explanation.
      aria-disabled={disabled ? undefined : !active || !canPlay}
      data-country={c.id}
      data-state={state}
      className={[
        'flex h-full w-full items-center gap-3 border-b border-white/5 px-3 text-start text-sm transition-colors',
        state === 'selected' && 'bg-[var(--coral)]/20 text-white',
        state === 'active' && 'text-[var(--text)] hover:bg-white/5',
        state === 'eliminated' && 'text-[var(--muted)]/60 line-through decoration-white/20',
        state === 'disabled' && 'cursor-help text-[var(--muted)]/70 italic',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span className="text-base leading-none" aria-hidden>
        {flagEmoji(c.iso2)}
      </span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {state === 'selected' && <span className="rounded-full bg-[var(--coral)] px-2 py-0.5 text-[10px] font-bold uppercase text-black">{t('game.selectedTag')}</span>}
      {state === 'eliminated' && <span className="sr-only">{t('game.eliminatedTag')}</span>}
      {state === 'disabled' && (
        <span className="text-[10px] uppercase not-italic">
          <span aria-hidden>ⓘ</span>
          <span className="sr-only">{t('map.legend.disabled')}</span>
        </span>
      )}
    </button>
  );
});
