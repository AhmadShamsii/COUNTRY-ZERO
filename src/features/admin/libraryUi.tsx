import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui';
import { toAppError } from '@/lib/errors';
import type { ContinentGroup } from '@/lib/engine/types';
import { DIFFICULTY_LABEL, LIBRARY_ERROR_TEXT, LIBRARY_STATUS_LABEL, libraryStatusTone, type LibraryStatus } from './libraryApi';

/**
 * Category colours are stored by name on each category (question_categories.color) and resolved here to the
 * theme tokens --cat-<name> in src/styles/index.css, which have a light and a dark value. Unknown names fall back
 * to the muted text colour.
 */
export const CATEGORY_COLOR_NAMES = ['green', 'emerald', 'brown', 'blue', 'purple', 'orange', 'red', 'pink', 'cyan', 'gold', 'indigo', 'slate', 'magenta', 'yellow', 'teal', 'grey'] as const;
export const categoryColorVar = (color: string | null | undefined) =>
  color && (CATEGORY_COLOR_NAMES as readonly string[]).includes(color) ? `var(--cat-${color})` : 'var(--muted)';

export function CategoryChip({ name, color, className }: { name: string; color: string | null | undefined; className?: string }) {
  const c = categoryColorVar(color);
  return (
    <span
      className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', className)}
      style={{ color: c, background: `color-mix(in srgb, ${c} 14%, transparent)` }}
      data-testid="category-chip"
    >
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: c }} />
      {name}
    </span>
  );
}

const DIFF_TONE: Record<number, 'good' | 'accent' | 'warn' | 'bad'> = { 1: 'good', 2: 'accent', 3: 'warn', 4: 'bad' };
export function DifficultyBadge({ d }: { d: number }) {
  return (
    <Badge tone={DIFF_TONE[d] ?? 'neutral'}>
      <span aria-hidden>{'●'.repeat(Math.max(1, Math.min(4, d)))}</span>
      {DIFFICULTY_LABEL[d] ?? `Level ${d}`}
    </Badge>
  );
}

export function LibraryStatusBadge({ s }: { s: string }) {
  return <Badge tone={libraryStatusTone(s)}>{LIBRARY_STATUS_LABEL[s as LibraryStatus] ?? s}</Badge>;
}

export const CONTINENT_SHORT: Record<ContinentGroup, string> = { africa: 'Africa', americas: 'Americas', asia_oceania: 'Asia & Oceania', europe: 'Europe' };

export function ModeTags({ world, continents, finalWorld, finalContinents }: { world: boolean; continents: ContinentGroup[]; finalWorld?: boolean; finalContinents?: ContinentGroup[] }) {
  const fc = new Set(finalContinents ?? []);
  return (
    <span className="flex min-w-[140px] flex-wrap gap-1">
      {world && <Tag strong={finalWorld}>World{finalWorld ? ' · final' : ''}</Tag>}
      {continents.map((c) => (
        <Tag key={c} strong={fc.has(c)}>
          {CONTINENT_SHORT[c]}
          {fc.has(c) ? ' · final' : ''}
        </Tag>
      ))}
      {!world && continents.length === 0 && <span className="text-xs text-[var(--muted)]">No mode</span>}
    </span>
  );
}

function Tag({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return (
    <span className={clsx('rounded-md px-1.5 py-0.5 text-[11px]', strong ? 'bg-[var(--gold)]/20 font-semibold text-[var(--text)]' : 'bg-fg/10 text-[var(--muted)]')}>{children}</span>
  );
}

/** Library error codes in plain English; other errors as the shared admin text. */
export function libraryErr(e: unknown): string {
  const a = toAppError(e);
  const raw = a.detail ?? a.code;
  // Longest code first, so 'initial_library_not_published' is not read as 'not_published'.
  const key = Object.keys(LIBRARY_ERROR_TEXT)
    .sort((x, y) => y.length - x.length)
    .find((k) => raw.includes(k));
  return key ? LIBRARY_ERROR_TEXT[key] : raw || 'Something went wrong.';
}

/** A labelled progress bar (value of target). */
export function Progress({ value, target, color }: { value: number; target: number; color?: string }) {
  const pct = target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-fg/10" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={value}>
      <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: color ?? 'var(--primary)' }} />
    </div>
  );
}
