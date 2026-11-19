import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import clsx from 'clsx';
import { useAuth } from '@/features/auth/AuthProvider';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { supabase } from '@/lib/supabase';
import { useSound } from '@/lib/sound';

/** No navigation bar: just the logo and compact controls (sound, language, account) in the top corner. */
export function Layout() {
  const { t } = useTranslation();
  const loc = useLocation();
  const fullBleed = loc.pathname.startsWith('/play/');
  const lobby = loc.pathname === '/';

  return (
    <div className={clsx('flex min-h-full flex-col', fullBleed && 'h-full')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-[var(--coral)] focus:px-3 focus:py-2 focus:text-black">
        {t('common.skipToContent')}
      </a>
      <header className={clsx('z-30', fullBleed ? 'border-b border-white/10 bg-[var(--panel-solid)]' : 'sticky top-0 bg-[var(--bg)]/80 backdrop-blur')}>
        <div className={clsx('mx-auto flex items-center gap-3 px-3 sm:px-4', fullBleed ? 'h-12' : 'h-14', !fullBleed && (lobby ? 'max-w-7xl' : 'max-w-6xl'))}>
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-extrabold tracking-tight" aria-label={t('common.appName')} data-testid="logo">
            <img src="/favicon.svg" alt="" width={26} height={26} />
            <span className={clsx(fullBleed && 'hidden sm:inline')}>
              Country<span className="text-[var(--coral)]">Zero</span>
            </span>
          </Link>
          <div className="ms-auto flex items-center gap-1.5 sm:gap-2" data-testid="top-controls">
            <SoundToggle />
            <LanguageSwitcher />
            <AccountMenu />
          </div>
        </div>
      </header>
      <main id="main" className={clsx('flex-1', fullBleed ? 'flex min-h-0 flex-col' : lobby ? 'mx-auto w-full max-w-7xl px-4 pb-6 pt-4' : 'mx-auto w-full max-w-6xl px-4 py-8')}>
        <Outlet />
      </main>
    </div>
  );
}

export function SoundToggle() {
  const { t } = useTranslation();
  const enabled = useSound((s) => s.enabled);
  const toggle = useSound((s) => s.toggle);
  const label = enabled ? t('sound.mute') : t('sound.unmute');
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={enabled}
      aria-label={label}
      title={label}
      className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-[var(--text)] hover:bg-white/10"
      data-testid="sound-toggle"
    >
      <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        {enabled ? <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> : <path d="m22 9-6 6M16 9l6 6" />}
      </svg>
    </button>
  );
}

const itemCls = 'flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-[var(--text)] outline-none data-[highlighted]:bg-white/10';

function AccountMenu() {
  const { t } = useTranslation();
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
          'flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold',
          signedIn ? 'border border-white/10 text-[var(--text)] hover:bg-white/10' : 'bg-[var(--coral)] text-[#1a0d06] hover:brightness-110',
        )}
        aria-label={t('nav.account')}
        data-testid="account-menu"
      >
        {signedIn ? (
          <>
            <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full bg-[var(--coral)]/25 text-[11px] text-[var(--coral)]">
              {(profile?.display_name ?? '?').slice(0, 1).toUpperCase()}
            </span>
            <span className="hidden max-w-28 truncate sm:inline">{profile?.display_name}</span>
          </>
        ) : (
          <span>{t('nav.login')}</span>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-48 rounded-xl border border-white/10 bg-[var(--panel-solid)] p-1 shadow-xl">
          {isGuest && <p className="px-3 py-2 text-xs text-[var(--muted)]">{t('guest.playingAs', { name: profile?.display_name ?? t('guest.guest') })}</p>}
          {!signedIn && (
            <>
              <DropdownMenu.Item className={itemCls} onSelect={() => nav(`/login?next=${next}`)} data-testid="menu-login">
                {t('nav.login')}
              </DropdownMenu.Item>
              <DropdownMenu.Item className={itemCls} onSelect={() => nav(`/register?next=${next}`)}>
                {t('nav.register')}
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 h-px bg-white/10" />
            </>
          )}
          <DropdownMenu.Item className={itemCls} onSelect={() => nav('/leaderboard')} data-testid="menu-leaderboard">
            {t('nav.leaderboard')}
          </DropdownMenu.Item>
          {signedIn && (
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
              <DropdownMenu.Separator className="my-1 h-px bg-white/10" />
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
