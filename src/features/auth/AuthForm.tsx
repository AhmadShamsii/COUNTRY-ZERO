import type { ReactNode } from 'react';
import { Card } from '@/components/ui';

export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-6 cz-fade">
      <Card>
        <h1 className="mb-5 font-display text-2xl font-extrabold">{title}</h1>
        {children}
      </Card>
    </div>
  );
}

export function Field({ label, hint, id, ...rest }: { label: string; hint?: string; id: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        {...rest}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-[var(--text)] focus:border-[var(--coral)] focus:outline-none"
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-[var(--muted)]">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Only allow same-origin relative redirects after login. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/';
  return next;
}
