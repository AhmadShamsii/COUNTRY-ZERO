/** Theme and sound controls (the website keeps these in its top bar, which the Reddit post doesn't have). */
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/lib/theme';
import { AudioControls } from '@/components/AudioControls';

export function ThemeToggle() {
  const { t } = useTranslation();
  const theme = useTheme((s) => s.theme);
  const toggle = useTheme((s) => s.toggle);
  const dark = theme === 'dark';
  const label = dark ? t('theme.useLight') : t('theme.useDark');
  return (
    <button type="button" onClick={toggle} aria-pressed={dark} aria-label={label} title={label} className="grid h-8 w-8 place-items-center rounded-xl text-[var(--text)] ring-1 ring-fg/15 hover:bg-fg/10" data-testid="theme-toggle">
      {dark ? (
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </button>
  );
}

export function Controls() {
  return (
    <div className="flex items-center gap-1.5">
      <AudioControls />
      <ThemeToggle />
    </div>
  );
}
