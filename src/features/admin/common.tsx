import type { ReactNode } from 'react';
import clsx from 'clsx';
import { toAppError } from '@/lib/errors';

export function H1({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-extrabold">{children}</h2>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-fg/10 bg-[var(--chip)] p-4">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-1 cz-num text-2xl">{value ?? '—'}</p>
    </div>
  );
}

export function errText(e: unknown): string {
  const a = toAppError(e);
  return a.code === 'unknown' ? (a.detail ?? 'Unknown error') : a.code;
}

export function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return (
    <p role={m.ok ? 'status' : 'alert'} className={clsx('rounded-lg px-3 py-2 text-sm', m.ok ? 'bg-[var(--teal)]/15 text-[var(--teal)]' : 'bg-[var(--danger)]/15 text-[var(--danger)]')}>
      {m.text}
    </p>
  );
}

export const inputCls = 'w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none';

export function Labeled({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-[var(--muted)]">{hint}</span>}
    </label>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-fg/10">
      <table className="w-full text-sm">
        <thead className="bg-fg/5 text-xs uppercase tracking-wider text-[var(--muted)]">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 text-start font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-fg/5 [&_td]:px-3 [&_td]:py-2">{children}</tbody>
      </table>
    </div>
  );
}

export type FeatureState = 'live' | 'partial' | 'experimental' | 'not_configured';
const STATE_TEXT: Record<FeatureState, string> = {
  live: 'Working',
  partial: 'Partly implemented',
  experimental: 'Experimental',
  not_configured: 'Not configured',
};

/** Honest status label for an admin feature. */
export function FeatureTag({ state, title }: { state: FeatureState; title?: string }) {
  return (
    <span
      title={title}
      data-testid="feature-tag"
      data-state={state}
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide',
        state === 'live' && 'bg-[var(--teal)]/15 text-[var(--teal)]',
        state === 'partial' && 'bg-[var(--gold)]/20 text-[var(--gold-ink,var(--gold))]',
        state === 'experimental' && 'bg-[var(--primary)]/15 text-[var(--primary)]',
        state === 'not_configured' && 'bg-fg/10 text-[var(--muted)]',
      )}
    >
      {STATE_TEXT[state]}
    </span>
  );
}

/** The three short blocks that open every admin section: what it is, why it matters, what you can do. */
export function SectionIntro({ what, how, can, state = 'live', note }: { what: string; how: string; can: string; state?: FeatureState; note?: string }) {
  const items: [string, string][] = [
    ['What is this?', what],
    ['How does it help?', how],
    ['What can I do here?', can],
  ];
  return (
    <div className="mb-6 space-y-2" data-testid="section-intro">
      <div className="grid gap-2 md:grid-cols-3">
        {items.map(([k, v]) => (
          <div key={k} className="rounded-xl bg-[var(--chip)] px-3 py-2.5 ring-1 ring-fg/10">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{k}</p>
            <p className="mt-0.5 text-sm leading-snug">{v}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
        <FeatureTag state={state} />
        {note && <span>{note}</span>}
      </div>
    </div>
  );
}

/** Small tab strip for sections that combine several pages. */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div role="tablist" className="mb-4 flex flex-wrap gap-1 rounded-xl bg-[var(--chip)] p-1 ring-1 ring-fg/10">
      {items.map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={clsx('rounded-lg px-3 py-1.5 text-sm font-semibold', value === k ? 'bg-[var(--panel-solid)] text-[var(--text)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--text)]')}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export const fmtDate = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
