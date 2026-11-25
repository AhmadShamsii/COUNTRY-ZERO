import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, normalizeLang } from '@/i18n';
import { track } from '@/lib/analytics';
import { useAuth } from '@/features/auth/AuthProvider';
import { api } from '@/services/api';

export function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const { session, profile, refreshProfile } = useAuth();
  const current = normalizeLang(i18n.language);
  const change = async (code: string) => {
    if (code === current) return;
    await i18n.changeLanguage(code);
    track('language_changed', { to: code });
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
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="flex items-center gap-1.5 rounded-lg border border-fg/10 px-2 py-1 text-sm sm:px-2.5 sm:py-1.5 text-[var(--text)] hover:bg-fg/10"
        aria-label={t('nav.language')}
        data-testid="language-switcher"
      >
        <span aria-hidden>🌐</span>
        <span className="uppercase">{current}</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-40 rounded-xl border border-fg/10 bg-[var(--panel-solid)] p-1 shadow-xl">
          {LANGUAGES.map((l) => (
            <DropdownMenu.Item
              key={l.code}
              onSelect={() => void change(l.code)}
              className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2 text-sm text-[var(--text)] outline-none data-[highlighted]:bg-fg/10"
              data-lang={l.code}
              dir={l.dir}
            >
              <span>{l.label}</span>
              {l.code === current && <span aria-hidden>✓</span>}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
