import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { LANGUAGES } from '@/i18n';
import { toAppError } from '@/lib/errors';

function timezones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['UTC'];
  } catch {
    return ['UTC'];
  }
}

export default function ProfilePage() {
  const { t, i18n } = useTranslation();
  const { profile, refreshProfile, session } = useAuth();
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: api.myStats });
  const [name, setName] = useState('');
  const [lang, setLang] = useState('en');
  const [tz, setTz] = useState('UTC');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (profile) {
      setName(profile.display_name);
      setLang(profile.language);
      setTz(profile.timezone);
    }
  }, [profile]);
  if (!profile) return <PageSpinner />;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.updateProfile(name.trim(), lang, tz);
      if (lang !== i18n.language) await i18n.changeLanguage(lang);
      refreshProfile();
      setMsg({ ok: true, text: t('profile.saved') });
    } catch (err) {
      const code = toAppError(err).code;
      setMsg({ ok: false, text: t(`errors.${code}`, { defaultValue: t('errors.unknown') }) });
    } finally {
      setBusy(false);
    }
  };
  const tzs = timezones();
  const s = stats.data;
  const cells: [string, string | number][] = s
    ? [
        [t('profile.played'), s.played],
        [t('profile.won'), s.won],
        [t('profile.lost'), s.lost],
        [t('profile.bestScore'), s.best_score ?? '—'],
        [t('profile.averageScore'), s.average_score != null ? Math.round(s.average_score * 10) / 10 : '—'],
        [t('profile.streak'), s.streak],
        [t('profile.perfect'), s.perfect_games],
      ]
    : [];

  return (
    <div className="grid gap-6 md:grid-cols-2 cz-fade">
      <Card>
        <h1 className="mb-1 font-display text-2xl font-extrabold">{t('profile.title')}</h1>
        <p className="mb-5 text-sm text-[var(--muted)]">{session?.user.email}</p>
        <form onSubmit={save} className="space-y-4" data-testid="profile-form">
          <div>
            <label htmlFor="pf-name" className="mb-1 block text-sm font-semibold">{t('profile.displayName')}</label>
            <input id="pf-name" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2" />
          </div>
          <div>
            <label htmlFor="pf-lang" className="mb-1 block text-sm font-semibold">{t('profile.language')}</label>
            <select id="pf-lang" value={lang} onChange={(e) => setLang(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2">
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pf-tz" className="mb-1 block text-sm font-semibold">{t('profile.timezone')}</label>
            <select id="pf-tz" value={tz} onChange={(e) => setTz(e.target.value)} aria-describedby="pf-tz-hint" className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2">
              {(tzs.includes(tz) ? tzs : [tz, ...tzs]).map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </select>
            <p id="pf-tz-hint" className="mt-1 text-xs text-[var(--muted)]">{t('profile.timezoneHint')}</p>
          </div>
          {msg && (
            <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-[var(--teal)]' : 'text-sm text-[#ff8fa6]'}>
              {msg.text}
            </p>
          )}
          <Button type="submit" disabled={busy}>{t('common.save')}</Button>
        </form>
      </Card>
      <Card>
        <h2 className="mb-4 font-display text-xl font-bold">{t('profile.stats')}</h2>
        {stats.isLoading ? (
          <PageSpinner />
        ) : stats.error ? (
          <ErrorBox error={stats.error} onRetry={() => stats.refetch()} />
        ) : (
          <dl className="grid grid-cols-2 gap-4" data-testid="stats">
            {cells.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-[var(--muted)]">{k}</dt>
                <dd className="font-display text-2xl font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Card>
    </div>
  );
}
