import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { useAuth } from '@/features/auth/AuthProvider';
import { useHowToPlay } from '@/components/HowToPlay';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { supabase } from '@/lib/supabase';

export function Layout() {
  const { t } = useTranslation();
  const { session, isAdmin, profile } = useAuth();
  const howto = useHowToPlay();
  const loc = useLocation();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const fullBleed = loc.pathname.startsWith('/play/');

  const links = [
    { to: '/', label: t('nav.home'), end: true },
    ...(session ? [{ to: '/archive', label: t('nav.archive') }] : []),
    { to: '/leaderboard', label: t('nav.leaderboard') },
    ...(session ? [{ to: '/profile', label: t('nav.profile') }] : []),
    ...(isAdmin ? [{ to: '/admin', label: t('nav.admin') }] : []),
  ];

  const logout = async () => {
    await supabase.auth.signOut();
    nav('/');
  };

  return (
    <div className={clsx('flex min-h-full flex-col', fullBleed && 'h-full')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-[var(--coral)] focus:px-3 focus:py-2 focus:text-black">
        {t('common.skipToContent')}
      </a>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[var(--bg)]/85 backdrop-blur">
        <div className={clsx('mx-auto flex h-14 items-center gap-3 px-4', !fullBleed && 'max-w-6xl')}>
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-extrabold tracking-tight" aria-label={t('common.appName')}>
            <img src="/favicon.svg" alt="" width={26} height={26} />
            <span>
              Country<span className="text-[var(--coral)]">Zero</span>
            </span>
          </Link>
          <nav className="ms-4 hidden items-center gap-1 md:flex" aria-label="Main">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) => clsx('rounded-lg px-3 py-1.5 text-sm', isActive ? 'bg-white/10 text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]')}
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-2">
            <button type="button" onClick={howto.open} className="rounded-lg px-2.5 py-1.5 text-sm text-[var(--muted)] hover:text-[var(--text)]" data-testid="open-howto">
              <span aria-hidden>?</span> <span className="hidden sm:inline">{t('nav.howToPlay')}</span>
            </button>
            <LanguageSwitcher />
            {session ? (
              <button type="button" onClick={logout} className="hidden rounded-lg px-2.5 py-1.5 text-sm text-[var(--muted)] hover:text-[var(--text)] md:inline" title={profile?.display_name}>
                {t('nav.logout')}
              </button>
            ) : (
              <Link to="/login" className="hidden rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold md:inline">
                {t('nav.login')}
              </Link>
            )}
            <button type="button" className="rounded-lg px-2 py-1.5 md:hidden" aria-expanded={menu} aria-controls="mobile-nav" onClick={() => setMenu((m) => !m)}>
              <span className="sr-only">{t('nav.menu')}</span>
              <span aria-hidden>☰</span>
            </button>
          </div>
        </div>
        {menu && (
          <nav id="mobile-nav" className="border-t border-white/10 px-4 py-2 md:hidden" aria-label="Mobile">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end} onClick={() => setMenu(false)} className="block rounded-lg px-3 py-2 text-sm">
                {l.label}
              </NavLink>
            ))}
            {session ? (
              <button type="button" onClick={() => { setMenu(false); void logout(); }} className="block w-full rounded-lg px-3 py-2 text-start text-sm">
                {t('nav.logout')}
              </button>
            ) : (
              <Link to="/login" onClick={() => setMenu(false)} className="block rounded-lg px-3 py-2 text-sm">
                {t('nav.login')}
              </Link>
            )}
          </nav>
        )}
      </header>
      <main id="main" className={clsx('flex-1', fullBleed ? 'flex min-h-0 flex-col' : 'mx-auto w-full max-w-6xl px-4 py-8')}>
        <Outlet />
      </main>
    </div>
  );
}
