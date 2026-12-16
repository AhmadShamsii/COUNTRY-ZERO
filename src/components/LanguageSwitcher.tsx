import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { LANGUAGES, normalizeLang } from '@/i18n';
import { track } from '@/lib/analytics';
import { sfx } from '@/lib/audio';
import { useAuth } from '@/features/auth/AuthProvider';
import { api } from '@/services/api';

/** The language choice, shown as a row of chips inside the Menu (moved out of the header, Ahmad 2026-12-16). */
export function LanguageSwitcher({ onChanged }: { onChanged?: () => void }) {
  const { t, i18n } = useTranslation();
  const { session, profile, refreshProfile } = useAuth();
  const current = normalizeLang(i18n.language);
  const change = async (code: string) => {
    if (code === current) return;
    sfx('click');
    await i18n.changeLanguage(code);
    track('language_changed', { to: code });
    onChanged?.();
    // Persist for signed-in players (also persisted locally for guests).
    if (session && profile) {
      try {
        await api.updateProfile(profile.display_name, code, profile.timezone);
        refreshProfile();
      } catch {
        /* local preference still applies */
      }
    }
  };
  return (
    <div role="radiogroup" aria-label={t('nav.language')} className="flex flex-wrap gap-1.5" data-testid="language-switcher">
      {LANGUAGES.map((l) => (
        <button
          key={l.code}
          type="button"
          role="radio"
          aria-checked={l.code === current}
          onClick={() => void change(l.code)}
          dir={l.dir}
          data-lang={l.code}
          className={clsx(
            'rounded-full px-3 py-1.5 text-sm font-semibold ring-1 transition',
            l.code === current ? 'bg-[var(--primary)] text-[var(--primary-ink)] ring-[var(--primary)]' : 'text-[var(--text)] ring-fg/15 hover:bg-fg/10',
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
