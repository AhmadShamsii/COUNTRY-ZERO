import { useLeaderboardOpen } from '@/features/leaderboard/useLeaderboardOpen';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import clsx from 'clsx';
import { useAuth } from '@/features/auth/AuthProvider';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { supabase } from '@/lib/supabase';
import { AudioControls } from '@/components/AudioControls';
import { SiteMenu } from '@/components/SiteMenu';
import { setScene } from '@/lib/audio';
import { useEffect } from 'react';
import { useTheme } from '@/lib/theme';
import { AchievementUnlocks } from '@/features/achievements/AchievementUnlocks';
import { Avatar } from '@/features/avatars/Avatar';
import { useGameStore } from '@/store/gameStore';
import { asset, isPortal, portalGameplay } from '@/lib/portal';

/** No navigation bar: just the logo and compact controls (sound, language, account) in the top corner. */
export function Layout() {
  const { t } = useTranslation();
  const loc = useLocation();
  const fullBleed = loc.pathname.startsWith('/play/') || loc.pathname === '/tutorial';
  const lobby = loc.pathname === '/';
  // Background music plays only while a round is in progress: from the game screen opening until the
  // game ends. Home, menus, results and the end-of-game screen stay quiet (sound effects still play).
  const gameOver = useGameStore((s) => s.phase === 'finished' || (!!s.attempt && s.attempt.status !== 'in_progress'));
  useEffect(() => {
    const p = loc.pathname;
    const inRound = (p.startsWith('/play/') || p === '/tutorial') && !gameOver;
    setScene(inRound ? 'game' : 'none');
    portalGameplay(inRound);
  }, [loc.pathname, gameOver]);

  // The game screen fits the window exactly: nothing inside it may make the page itself scroll.
  return (
    <div className={clsx('flex min-h-full flex-col', (fullBleed || lobby) && 'h-full', fullBleed && 'overflow-hidden')}>
      {/* Hash routing (portal builds) would read #main as a route, so the skip link moves focus itself. */}
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }} className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-[var(--primary)] focus:px-3 focus:py-2 focus:text-[var(--primary-ink)]">
        {t('common.skipToContent')}
      </a>
      <header className={clsx('z-30', fullBleed ? 'border-b border-fg/10 bg-[var(--panel-solid)]' : lobby ? 'absolute inset-x-0 top-0' : 'sticky top-0 bg-[var(--bg)]/85 backdrop-blur')}>
        <div className={clsx('mx-auto flex items-center gap-3 px-3 sm:px-4', fullBleed ? 'h-11 sm:h-12' : 'h-14', !fullBleed && (lobby ? 'max-w-7xl' : 'max-w-6xl'))}>
          <Link to="/" className="pointer-events-auto flex shrink-0 items-center gap-2 font-display text-[15px] min-[420px]:text-lg" aria-label={t('common.appName')} data-testid="logo">
            <img src={asset('favicon.svg')} alt="" width={26} height={26} />
            <span className={clsx(fullBleed && 'hidden sm:inline')}>
              Kli<span className="text-[var(--primary)]">minate</span>
            </span>
          </Link>
          <div className="ms-auto flex items-center gap-1 sm:gap-2" data-testid="top-controls">
            <SiteMenu />
            <AudioControls />
            <ThemeToggle />
            <LanguageSwitcher />
            <AccountMenu />
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className={clsx('flex-1', fullBleed ? 'flex min-h-0 flex-col' : lobby ? 'relative flex min-h-[100dvh] flex-col pt-14' : 'mx-auto w-full max-w-6xl px-4 py-8')}>
        <Outlet />
      </main>
      <AchievementUnlocks />
    </div>
  );
}

export function ThemeToggle() {
  const { t } = useTranslation();
  const theme = useTheme((s) => s.theme);
  const toggle = useTheme((s) => s.toggle);
  const dark = theme === 'dark';
  const label = dark ? t('theme.useLight') : t('theme.useDark');
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      aria-label={label}
      title={label}
      className="grid h-8 w-8 place-items-center rounded-xl text-[var(--text)] ring-1 max-sm:hidden sm:h-9 sm:w-9 ring-fg/15 hover:bg-fg/10"
      data-testid="theme-toggle"
      data-theme-state={theme}
    >
      {dark ? (
        <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </button>
  );
}

const itemCls = 'flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-[var(--text)] outline-none data-[highlighted]:bg-fg/10';

function AccountMenu() {
  const { t } = useTranslation();
  const boards = useLeaderboardOpen();
  const { session, isAdmin, isGuest, profile } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const next = encodeURIComponent(loc.pathname === '/login' || loc.pathname === '/register' ? '/' : loc.pathname);
  const logout = async () => {
    await supabase.auth.signOut();
    nav('/');
  };
  const signedIn = !!session && !isGuest;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className={clsx(
          'flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold',
          signedIn ? 'border border-fg/10 text-[var(--text)] hover:bg-fg/10' : 'bg-[var(--primary)] text-[var(--primary-ink)] hover:brightness-110',
        )}
        aria-label={t('nav.account')}
        data-testid="account-menu"
      >
        {signedIn ? (
          <>
            <Avatar id={profile?.avatar} size={20} className="shrink-0" />
            <span className="hidden max-w-28 truncate sm:inline">{profile?.display_name}</span>
          </>
        ) : (
          <span>{isPortal ? t('nav.account') : t('nav.login')}</span>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-48 rounded-xl border border-fg/10 bg-[var(--panel-solid)] p-1 shadow-xl">
          {isGuest && <p className="px-3 py-2 text-xs text-[var(--muted)]">{t('guest.playingAs', { name: profile?.display_name ?? t('guest.guest') })}</p>}
          {!signedIn && !isPortal && (
            <>
              <DropdownMenu.Item className={itemCls} onSelect={() => nav(`/login?next=${next}`)} data-testid="menu-login">
                {t('nav.login')}
              </DropdownMenu.Item>
              <DropdownMenu.Item className={itemCls} onSelect={() => nav(`/register?next=${next}`)}>
                {t('nav.register')}
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 h-px bg-fg/10" />
            </>
          )}
          {boards.any && (
            <DropdownMenu.Item className={itemCls} onSelect={() => nav('/leaderboard')} data-testid="menu-leaderboard">
              {t('nav.leaderboard')}
            </DropdownMenu.Item>
          )}
          {!!session && (
            <DropdownMenu.Item className={itemCls} onSelect={() => nav('/profile')} data-testid="menu-profile">
              {t('nav.profile')}
            </DropdownMenu.Item>
          )}
          {isAdmin && (
            <DropdownMenu.Item className={itemCls} onSelect={() => nav('/admin')} data-testid="menu-admin">
              {t('nav.admin')}
            </DropdownMenu.Item>
          )}
          {signedIn && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-fg/10" />
              <DropdownMenu.Item className={itemCls} onSelect={() => void logout()} data-testid="menu-logout">
                {t('nav.logout')}
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
