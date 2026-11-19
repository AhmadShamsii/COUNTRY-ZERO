import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card } from '@/components/ui';
import { signInWithGoogle, useAuth } from './AuthProvider';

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

/** "Continue with Google". Shows the server's message if the provider is not enabled. */
export function GoogleButton({ next, className }: { next: string; className?: string }) {
  const { t } = useTranslation();
  const { prepareUpgrade } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle(next, prepareUpgrade);
    } catch (e) {
      setBusy(false);
      const msg = String((e as Error)?.message ?? '');
      setError(/provider is not enabled|unsupported provider/i.test(msg) ? t('auth.googleUnavailable') : t('errors.unknown'));
    }
  };
  return (
    <div className={className}>
      <Button type="button" variant="secondary" className="w-full" onClick={() => void go()} disabled={busy} data-testid="google-signin">
        <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        {t('auth.google')}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-[#ff8fa6]">
          {error}
        </p>
      )}
    </div>
  );
}

export function OrDivider() {
  const { t } = useTranslation();
  return (
    <div className="my-4 flex items-center gap-3 text-xs uppercase tracking-wider text-[var(--muted)]" aria-hidden>
      <span className="h-px flex-1 bg-white/10" />
      {t('common.or')}
      <span className="h-px flex-1 bg-white/10" />
    </div>
  );
}
