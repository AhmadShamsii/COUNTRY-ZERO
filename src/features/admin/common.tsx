import type { ReactNode } from 'react';
import clsx from 'clsx';
import { toAppError } from '@/lib/errors';

export function H1({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-display text-2xl font-extrabold">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold tabular-nums">{value ?? '—'}</p>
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
    <p role={m.ok ? 'status' : 'alert'} className={clsx('rounded-lg px-3 py-2 text-sm', m.ok ? 'bg-[var(--teal)]/15 text-[var(--teal)]' : 'bg-[var(--danger)]/15 text-[#ff8fa6]')}>
      {m.text}
    </p>
  );
}

export const inputCls = 'w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--coral)] focus:outline-none';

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
    <div className="overflow-x-auto rounded-xl border border-white/10">
      <table className="w-full text-sm">
        <thead className="bg-white/5 text-xs uppercase tracking-wider text-[var(--muted)]">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 text-start font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-white/5 [&_td]:px-3 [&_td]:py-2">{children}</tbody>
      </table>
    </div>
  );
}
