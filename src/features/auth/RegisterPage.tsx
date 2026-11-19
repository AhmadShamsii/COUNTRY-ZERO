import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui';
import { acquisitionSource, track } from '@/lib/analytics';
import { normalizeLang } from '@/i18n';
import { useAuth } from './AuthProvider';
import { AuthShell, Field, GoogleButton, OrDivider, safeNext } from './AuthForm';

export default function RegisterPage() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { session, isGuest, prepareUpgrade } = useAuth();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (session && !isGuest) return <Navigate to={next} replace />;

  const nameOk = name.trim().length >= 2 && name.trim().length <= 32;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!nameOk) return setError(t('errors.display_name_invalid'));
    if (password.length < 8) return setError(t('auth.passwordHint'));
    setBusy(true);
    setError(null);
    await prepareUpgrade();
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          display_name: name.trim(),
          language: normalizeLang(i18n.language),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          acquisition_source: acquisitionSource() ?? undefined,
        },
      },
    });
    setBusy(false);
    if (err) return setError(/fetch|network/i.test(err.message) ? t('errors.network') : err.message);
    track('registration_completed', { source: acquisitionSource() ?? 'direct' });
    if (data.session) nav(next, { replace: true });
    else setDone(true);
  };

  return (
    <AuthShell title={t('auth.registerTitle')}>
      {done ? (
        <p role="status">{t('auth.checkEmail')}</p>
      ) : (
        <>
        {isGuest && <p className="mb-4 text-sm text-[var(--muted)]">{t('auth.guestKeepsProgress')}</p>}
        <GoogleButton next={next} />
        <OrDivider />
        <form onSubmit={submit} noValidate data-testid="register-form">
          <Field id="name" label={t('auth.displayName')} hint={t('auth.displayNameHint')} autoComplete="nickname" maxLength={32} required value={name} onChange={(e) => setName(e.target.value)} />
          <Field id="email" label={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field id="password" label={t('auth.password')} hint={t('auth.passwordHint')} type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && (
            <p role="alert" className="mb-3 text-sm text-[var(--danger)]">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {t('auth.submitRegister')}
          </Button>
        </form>
        </>
      )}
      <p className="mt-4 text-sm text-[var(--muted)]">
        {t('auth.haveAccount')}{' '}
        <Link className="font-semibold text-[var(--primary)]" to="/login">
          {t('nav.login')}
        </Link>
      </p>
    </AuthShell>
  );
}
