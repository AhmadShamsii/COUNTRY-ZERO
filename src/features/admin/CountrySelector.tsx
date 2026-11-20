import { useMemo, useState } from 'react';
import { COUNTRIES, BY_ID, normalizeSearch } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { inputCls } from './common';

/**
 * Canonical country selector for answer sets and evidence. Stores canonical country ids only.
 * Non-playable entities are listed (so the admin can see they exist) but cannot be added to an answer set.
 */
export function CountrySelector({
  value,
  onChange,
  disabled,
  label = 'Countries',
  testId = 'country-selector',
  allowNonPlayable = false,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  label?: string;
  testId?: string;
  allowNonPlayable?: boolean;
}) {
  const [filter, setFilter] = useState('');
  const [showSelected, setShowSelected] = useState(false);
  const sel = useMemo(() => new Set(value), [value]);
  const nq = normalizeSearch(filter);
  const list = useMemo(
    () =>
      COUNTRIES.filter((c) => (!nq || c.search.includes(nq) || c.id.toLowerCase() === nq) && (!showSelected || sel.has(c.id))).sort(
        (a, b) => Number(b.playable) - Number(a.playable) || a.name.localeCompare(b.name),
      ),
    [nq, showSelected, sel],
  );
  const add = (id: string) => !sel.has(id) && onChange([...value, id]);
  const remove = (id: string) => onChange(value.filter((x) => x !== id));
  const playableSelected = value.filter((id) => BY_ID.get(id)?.playable).length;
  return (
    <div data-testid={testId}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          className={`${inputCls} max-w-xs`}
          placeholder={`Search ${label.toLowerCase()} (name or code)`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const first = list.find((c) => (c.playable || allowNonPlayable) && !sel.has(c.id));
              if (first && !disabled) {
                add(first.id);
                setFilter('');
              }
            }
          }}
          aria-label={`Search ${label}`}
          disabled={disabled}
        />
        <span className="text-xs font-semibold" data-testid={`${testId}-count`}>
          {value.length} selected{value.length !== playableSelected ? ` (${playableSelected} playable)` : ''}
        </span>
        <label className="flex items-center gap-1 text-xs text-[var(--muted)]">
          <input type="checkbox" checked={showSelected} onChange={(e) => setShowSelected(e.target.checked)} /> show selected only
        </label>
        {value.length > 0 && !disabled && (
          <button type="button" className="text-xs underline" onClick={() => onChange([])}>
            clear all
          </button>
        )}
      </div>
      {value.length > 0 && (
        <ul className="mb-2 flex max-h-28 flex-wrap gap-1 overflow-y-auto" aria-label={`Selected ${label}`}>
          {[...value]
            .sort((a, b) => (BY_ID.get(a)?.name ?? a).localeCompare(BY_ID.get(b)?.name ?? b))
            .map((id) => (
              <li key={id} className="inline-flex items-center gap-1 rounded-full bg-fg/10 py-0.5 pe-1 ps-1.5 text-xs">
                <Flag id={id} size={14} />
                {BY_ID.get(id)?.name ?? id}
                {!disabled && (
                  <button type="button" aria-label={`Remove ${BY_ID.get(id)?.name ?? id}`} className="grid h-4 w-4 place-items-center rounded-full hover:bg-fg/20" onClick={() => remove(id)}>
                    ×
                  </button>
                )}
              </li>
            ))}
        </ul>
      )}
      <div className="grid max-h-60 grid-cols-1 gap-x-3 overflow-y-auto rounded-lg border border-fg/10 p-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {list.map((c) => {
          const blocked = !c.playable && !allowNonPlayable;
          return (
            <label key={c.id} className={`flex items-center gap-2 py-0.5 ${blocked ? 'opacity-50' : ''}`} title={blocked ? 'Not a playable country: cannot be part of an answer set' : c.id}>
              <input type="checkbox" checked={sel.has(c.id)} onChange={() => (sel.has(c.id) ? remove(c.id) : add(c.id))} disabled={disabled || (blocked && !sel.has(c.id))} />
              <Flag id={c.id} size={16} />
              <span className="truncate">{c.name}</span>
              {!c.playable && <span className="shrink-0 rounded bg-fg/10 px-1 text-[10px] text-[var(--muted)]">not playable</span>}
            </label>
          );
        })}
        {!list.length && <p className="col-span-full py-2 text-xs text-[var(--muted)]">No match.</p>}
      </div>
    </div>
  );
}
