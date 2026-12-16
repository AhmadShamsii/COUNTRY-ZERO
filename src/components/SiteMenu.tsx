import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@/components/ui';
import { DISCORD_BOT_INVITE } from '@/components/DiscordInvite';
import { isPortal } from '@/lib/portal';
import { useHowToPlay } from '@/components/HowToPlay';
import { useLeaderboardOpen } from '@/features/leaderboard/useLeaderboardOpen';
import { AboutDialog, FeedbackDialog } from '@/features/home/LobbyDialogs';
import { useTheme } from '@/lib/theme';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

type MenuAction = 'about' | 'rules' | 'scoring' | 'feedback' | 'contact';

/**
 * The header's Menu button (Ahmad 2026-12-15): it replaces the footer links and opens a card of tiles,
 * Support the team on top, then the game info, then help and the small links.
 */
export function SiteMenu() {
  const { t } = useTranslation();
  const howto = useHowToPlay();
  const showLeaderboard = useLeaderboardOpen().any;
  const theme = useTheme((s) => s.theme);
  const toggleTheme = useTheme((s) => s.toggle);
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState<null | 'about' | 'feedback' | 'contact'>(null);
  const run = (a: MenuAction) => {
    setOpen(false);
    if (a === 'rules' || a === 'scoring') howto.open(a);
    else setModal(a);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={t('menu.open')}
        className="group flex h-8 items-center gap-1.5 rounded-xl px-2 font-game text-sm font-extrabold text-[var(--text)] ring-1 ring-fg/15 hover:bg-fg/10 sm:h-9 sm:pe-3"
        data-testid="site-menu-btn"
      >
        <span className="grid h-5 w-5 place-items-center text-[var(--primary)] transition-transform group-hover:rotate-90">
          <DotsIcon />
        </span>
        <span className="hidden sm:inline">{t('menu.open')}</span>
      </button>
      <AboutDialog open={modal === 'about'} onOpenChange={(o) => !o && setModal(null)} />
      <FeedbackDialog open={modal === 'feedback' || modal === 'contact'} kind={modal === 'contact' ? 'contact' : 'feedback'} onOpenChange={(o) => !o && setModal(null)} />

      <Dialog open={open} onOpenChange={setOpen} title={t('menu.title')} testId="site-menu">
        <div className="space-y-4">
          {!isPortal && (
            <Link
              to="/support"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-2xl bg-[var(--gold)]/15 p-3 ring-2 ring-[var(--gold)]/60 transition hover:bg-[var(--gold)]/25"
              data-testid="menu-support"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--gold)] text-2xl shadow-[0_3px_0_0_color-mix(in_oklab,var(--gold)_55%,black)]" aria-hidden>
                💛
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-game font-extrabold">{t('menu.support')}</span>
                <span className="block text-xs text-[var(--muted)]">{t('menu.supportSub')}</span>
              </span>
              <span aria-hidden className="text-[var(--gold)] rtl:rotate-180">➜</span>
            </Link>
          )}

          <Group label={t('menu.game')}>
            <Tile icon="🌍" title={t('footer.about')} sub={t('menu.aboutSub')} onClick={() => run('about')} testId="menu-about" />
            <Tile icon="❓" title={t('nav.howToPlay')} sub={t('menu.rulesSub')} onClick={() => run('rules')} testId="menu-howto" />
            <Tile icon="🎯" title={t('footer.scoring')} sub={t('menu.scoringSub')} onClick={() => run('scoring')} testId="menu-scoring" />
            <Tile icon="🗺️" title={t('atlas.homeButton')} sub={t('menu.atlasSub')} to="/atlas" onClick={() => setOpen(false)} testId="menu-atlas" />
            {showLeaderboard && <Tile icon="🏆" title={t('nav.leaderboard')} sub={t('menu.leaderboardSub')} to="/leaderboard" onClick={() => setOpen(false)} testId="menu-leaderboard" />}
          </Group>

          <Group label={t('menu.help')}>
            <Tile icon="💬" title={t('footer.feedback')} sub={t('menu.feedbackSub')} onClick={() => run('feedback')} testId="menu-feedback" />
            <Tile icon="✉️" title={t('footer.contact')} sub={t('menu.contactSub')} onClick={() => run('contact')} testId="menu-contact" />
          </Group>

          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--muted)]">🌐 {t('nav.language')}</h3>
            <LanguageSwitcher />
          </section>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-fg/10 pt-3 text-sm text-[var(--muted)]">
            {!isPortal && (
              <a href={DISCORD_BOT_INVITE} target="_blank" rel="noreferrer noopener" className="hover:text-[var(--text)]" data-testid="discord-invite">
                {t('discord.footer')}
              </a>
            )}
            <Link to="/privacy" onClick={() => setOpen(false)} className="hover:text-[var(--text)]">
              {t('footer.privacy')}
            </Link>
            {/* The header drops its theme button on phones to make room for Menu, so it lives here too. */}
            <button type="button" onClick={toggleTheme} className="ms-auto hover:text-[var(--text)]" data-testid="menu-theme">
              {theme === 'dark' ? `☀️ ${t('theme.useLight')}` : `🌙 ${t('theme.useDark')}`}
            </button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--muted)]">{label}</h3>
      <div className="grid grid-cols-2 gap-2">{children}</div>
    </section>
  );
}

function Tile({ icon, title, sub, onClick, to, testId }: { icon: string; title: string; sub: string; onClick: () => void; to?: string; testId: string }) {
  const cls =
    'flex min-h-[4.5rem] flex-col items-start gap-0.5 rounded-2xl border-2 border-fg/10 bg-fg/[0.03] p-3 text-start transition hover:border-[var(--primary)]/50 hover:bg-[var(--primary)]/[0.06] active:translate-y-[1px]';
  const body = (
    <>
      <span className="text-xl leading-none" aria-hidden>{icon}</span>
      <span className="mt-1 font-game text-[15px] font-extrabold leading-tight">{title}</span>
      <span className="text-xs leading-snug text-[var(--muted)]">{sub}</span>
    </>
  );
  return to ? (
    <Link to={to} onClick={onClick} className={cls} data-testid={testId}>{body}</Link>
  ) : (
    <button type="button" onClick={onClick} className={cls} data-testid={testId}>{body}</button>
  );
}

function DotsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <circle cx="5" cy="5" r="2.4" /><circle cx="12" cy="5" r="2.4" /><circle cx="19" cy="5" r="2.4" />
      <circle cx="5" cy="12" r="2.4" /><circle cx="12" cy="12" r="2.4" /><circle cx="19" cy="12" r="2.4" />
      <circle cx="5" cy="19" r="2.4" /><circle cx="12" cy="19" r="2.4" /><circle cx="19" cy="19" r="2.4" />
    </svg>
  );
}
