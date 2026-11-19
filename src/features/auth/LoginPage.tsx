import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui';
import { useAuth } from './AuthProvider';
import { AuthShell, Field, GoogleButton, OrDivider, safeNext } from './AuthForm';

export default function LoginPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { session, isGuest, prepareUpgrade } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session && !isGuest) return <Navigate to={next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    await prepareUpgrade();
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) {
      setError(/fetch|network/i.test(err.message) ? t('errors.network') : t('auth.invalid'));
      return;
    }
    nav(next, { replace: true });
  };

  return (
    <AuthShell title={t('auth.loginTitle')}>
      {isGuest && <p className="mb-4 text-sm text-[var(--muted)]">{t('auth.guestKeepsProgress')}</p>}
      <GoogleButton next={next} />
      <OrDivider />
      <form onSubmit={submit} noValidate data-testid="login-form">
        <Field id="email" label={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field id="password" label={t('auth.password')} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && (
          <p role="alert" className="mb-3 text-sm text-[var(--danger)]">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy || !email || !password}>
          {t('auth.submitLogin')}
        </Button>
      </form>
      <p className="mt-4 text-sm text-[var(--muted)]">
        {t('auth.noAccount')}{' '}
        <Link className="font-semibold text-[var(--primary)]" to={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}>
          {t('nav.register')}
        </Link>
      </p>
    </AuthShell>
  );
}
