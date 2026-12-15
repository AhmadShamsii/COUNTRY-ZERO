import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { buttonClass } from '@/components/ui';
import { DISCORD_BOT_INVITE } from '@/components/DiscordInvite';
import { asset } from '@/lib/portal';
import { useTheme } from '@/lib/theme';
import { COFFEE_PRICE, SUPPORT_MONTHLY_URL, SUPPORT_URL } from './config';
import { checkoutUrl } from './checkout';

const PRESETS = [1, 3, 5];

/**
 * "Support Kliminate": a note from the team and a coffee picker, laid out like a Buy Me a Coffee page
 * (Ahmad 2026-12-15, after Farflung's). No supporter count or supporter list for now.
 * Payment itself happens on the tip page (SUPPORT_URL).
 */
export default function SupportPage() {
  const { t, i18n } = useTranslation();
  const [cups, setCups] = useState(3);
  const [monthly, setMonthly] = useState(false);
  const theme = useTheme((s) => s.theme);
  const base = monthly ? SUPPORT_MONTHLY_URL : SUPPORT_URL;
  const url = base && checkoutUrl(base, cups * COFFEE_PRICE, theme);
  const money = (n: number) => new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
  const amount = money(cups * COFFEE_PRICE);
  return (
    <div className="mx-auto max-w-5xl pb-6" data-testid="support-page">
      <header className="mb-6 flex items-center gap-4">
        <img src={asset('favicon.svg')} alt="" width={64} height={64} className="h-14 w-14 rounded-2xl bg-[var(--panel-solid)] p-2 ring-1 ring-fg/10 sm:h-16 sm:w-16" />
        <div>
          <h1 className="font-display text-3xl leading-tight sm:text-4xl">{t('support.title')}</h1>
          <p className="text-[var(--muted)]">{t('support.tagline')}</p>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_400px] lg:items-start">
        <section className="space-y-5 rounded-3xl bg-[var(--panel-solid)] p-6 ring-1 ring-fg/10 sm:p-8" aria-labelledby="about">
          <h2 id="about" className="font-display text-xl">{t('support.aboutTitle')}</h2>
          <div className="space-y-3 leading-relaxed text-[var(--muted)]">
            <p>{t('support.note1')}</p>
            <p>{t('support.note2')}</p>
            <p className="font-game font-extrabold text-[var(--text)]">{t('support.sign')}</p>
          </div>
          <Link to="/" className="inline-block font-semibold text-[var(--primary)] hover:underline">kliminate.com</Link>

          <div className="border-t border-fg/10 pt-5">
            <h2 className="mb-4 font-display text-xl">{t('support.paysTitle')}</h2>
            <ul className="space-y-4">
              {(['servers', 'puzzles', 'features'] as const).map((k, i) => (
                <li key={k} className="flex gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-fg/[0.05] text-xl" aria-hidden>{['🖥️', '🧩', '✨'][i]}</span>
                  <span>
                    <span className="block font-game font-extrabold">{t(`support.pays.${k}T`)}</span>
                    <span className="block text-sm text-[var(--muted)]">{t(`support.pays.${k}`)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="rounded-3xl bg-[var(--panel-solid)] p-6 ring-2 ring-[var(--gold)]/70 lg:sticky lg:top-20" aria-labelledby="buy" data-testid="coffee-card">
          <h2 id="buy" className="font-display text-xl">{t('support.buyTitle')}</h2>

          <div className="mt-4 grid grid-cols-2 rounded-2xl bg-fg/[0.05] p-1 text-sm font-bold" role="radiogroup">
            {[false, true].map((m) => (
              <button
                key={String(m)}
                type="button"
                role="radio"
                aria-checked={monthly === m}
                onClick={() => setMonthly(m)}
                className={clsx('rounded-xl py-2', monthly === m ? 'bg-[var(--panel-solid)] text-[var(--text)] shadow ring-1 ring-fg/10' : 'text-[var(--muted)]')}
                data-testid={m ? 'support-monthly' : 'support-once'}
              >
                {m ? t('support.monthly') : t('support.once')}
              </button>
            ))}
          </div>

          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[var(--gold)]/12 p-3 ring-1 ring-[var(--gold)]/40">
            <span className="text-4xl" aria-hidden>☕</span>
            <span className="text-lg font-bold text-[var(--muted)]" aria-hidden>×</span>
            <div className="flex flex-1 flex-wrap gap-2">
              {PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCups(n)}
                  aria-pressed={cups === n}
                  className={clsx(
                    'grid h-11 w-11 place-items-center rounded-full font-game text-lg font-extrabold ring-2 transition',
                    cups === n ? 'bg-[var(--gold)] text-[var(--gold-ink)] ring-[var(--gold)]' : 'bg-[var(--panel-solid)] ring-fg/15 hover:ring-[var(--gold)]',
                  )}
                  data-testid={`cups-${n}`}
                >
                  {n}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={100}
                inputMode="numeric"
                aria-label={t('support.custom')}
                placeholder={t('support.custom')}
                value={PRESETS.includes(cups) ? '' : cups}
                onChange={(e) => setCups(Math.min(100, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                className="h-11 w-16 rounded-full bg-[var(--input)] text-center font-game font-extrabold ring-2 ring-fg/15 focus:outline-none focus:ring-[var(--gold)]"
                data-testid="cups-custom"
              />
            </div>
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">{t('support.each', { price: money(COFFEE_PRICE) })}</p>

          {url ? (
            <a href={url} target="_blank" rel="noreferrer noopener" className={buttonClass('gold', 'lg', 'mt-5 w-full')} data-testid="support-go">
              {monthly ? t('support.ctaMonthly', { amount }) : t('support.cta', { amount })}
            </a>
          ) : (
            <span className={buttonClass('ghost', 'lg', 'mt-5 w-full cursor-default')} aria-disabled data-testid="support-soon">
              {t('support.soon')}
            </span>
          )}
          <p className="mt-3 text-center text-xs leading-relaxed text-[var(--muted)]">{t('support.next')}</p>
          <p className="mt-1 text-center text-xs text-[var(--muted)]">🔒 {t('support.secure')}</p>
        </section>
      </div>

      <section aria-labelledby="free" className="mt-10 text-center">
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
