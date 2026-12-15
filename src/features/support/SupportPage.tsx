import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { buttonClass } from '@/components/ui';
import { DISCORD_BOT_INVITE } from '@/components/DiscordInvite';
import { SUPPORT_URL } from './config';

const TIERS = [
  { id: 'one', cups: 1, icon: '☕' },
  { id: 'three', cups: 3, icon: '☕☕☕', featured: true },
  { id: 'monthly', cups: 0, icon: '🌍' },
] as const;

/** "Support the team": a custom page that sends players to the team's tip page (SUPPORT_URL). */
export default function SupportPage() {
  const { t } = useTranslation();
  const live = SUPPORT_URL !== '';
  return (
    <div className="mx-auto max-w-3xl space-y-10 pb-6" data-testid="support-page">
      <header className="relative overflow-hidden rounded-3xl bg-[var(--panel-solid)] px-6 py-8 text-center ring-1 ring-fg/10 sm:px-10 sm:py-10">
        <div className="pointer-events-none absolute -top-16 start-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-[var(--gold)]/25 blur-3xl rtl:translate-x-1/2" aria-hidden />
        <div className="relative mx-auto mb-4 grid h-20 w-20 place-items-center rounded-3xl bg-[var(--gold)] text-5xl shadow-[0_6px_0_0_color-mix(in_oklab,var(--gold)_55%,black)]" aria-hidden>
          ☕
        </div>
        <h1 className="relative font-display text-3xl leading-tight sm:text-5xl">{t('support.title')}</h1>
        <p className="relative mx-auto mt-3 max-w-xl text-[var(--muted)] sm:text-lg">{t('support.lead')}</p>
      </header>

      <section aria-labelledby="tiers">
        <h2 id="tiers" className="mb-4 font-display text-xl sm:text-2xl">{t('support.pickTitle')}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {TIERS.map((tier) => {
            const featured = 'featured' in tier && tier.featured;
            return (
              <div
                key={tier.id}
                className={clsx(
                  'relative flex flex-col rounded-3xl bg-[var(--panel-solid)] p-5 ring-2',
                  featured ? 'ring-[var(--gold)]' : 'ring-fg/10',
                )}
                data-testid={`tier-${tier.id}`}
              >
                {featured && (
                  <span className="absolute -top-3 start-5 rounded-full bg-[var(--gold)] px-3 py-0.5 font-game text-xs font-extrabold text-[var(--gold-ink)]">
                    {t('support.popular')}
                  </span>
                )}
                <span className="text-2xl" aria-hidden>{tier.icon}</span>
                <h3 className="mt-2 font-game text-lg font-extrabold">{t(`support.tiers.${tier.id}.name`)}</h3>
                <p className="mt-1 flex-1 text-sm text-[var(--muted)]">{t(`support.tiers.${tier.id}.body`)}</p>
                {live ? (
                  <a
                    href={SUPPORT_URL}
                    target="_blank"
                    rel="noreferrer noopener"
                    className={buttonClass(featured ? 'gold' : 'secondary', 'md', 'mt-4 w-full')}
                    data-testid={`support-go-${tier.id}`}
                  >
                    {t(`support.tiers.${tier.id}.cta`)}
                  </a>
                ) : (
                  <span className={buttonClass('ghost', 'md', 'mt-4 w-full cursor-default')} aria-disabled>
                    {t('support.soon')}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-center text-xs text-[var(--muted)]">{t('support.secure')}</p>
      </section>

      <section aria-labelledby="pays" className="rounded-3xl bg-[var(--panel-solid)] p-6 ring-1 ring-fg/10">
        <h2 id="pays" className="mb-4 font-display text-xl sm:text-2xl">{t('support.paysTitle')}</h2>
        <ul className="grid gap-4 sm:grid-cols-3">
          {(['servers', 'puzzles', 'features'] as const).map((k, i) => (
            <li key={k} className="flex gap-3">
              <span className="text-2xl" aria-hidden>{['🖥️', '🧩', '✨'][i]}</span>
              <span>
                <span className="block font-game font-extrabold">{t(`support.pays.${k}T`)}</span>
                <span className="block text-sm text-[var(--muted)]">{t(`support.pays.${k}`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="free" className="text-center">
        <h2 id="free" className="font-display text-xl sm:text-2xl">{t('support.freeTitle')}</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--muted)]">{t('support.freeBody')}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Link to="/" className={buttonClass('primary', 'md')}>{t('support.play')}</Link>
          <a href={DISCORD_BOT_INVITE} target="_blank" rel="noreferrer noopener" className={buttonClass('secondary', 'md')}>
            {t('discord.add')}
          </a>
        </div>
      </section>
    </div>
  );
}
