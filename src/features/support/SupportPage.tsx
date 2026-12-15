import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { buttonClass } from '@/components/ui';
import { DISCORD_BOT_INVITE } from '@/components/DiscordInvite';
import { asset } from '@/lib/portal';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/features/auth/AuthProvider';
import { MONTHLY_PRICE, SUPPORT_MONTHLY_URL, SUPPORT_URL } from './config';
import { checkoutUrl } from './checkout';

const PRESETS = [5, 10, 25];
const MIN = 5;

/**
 * "Become a Kliminate Supporter", laid out like Farflung's Buy Me a Coffee page (Ahmad 2026-12-15), without a
 * supporter count or list. Polar does not allow donations, so this sells the Supporter Pack: a digital product
 * whose benefit is the Supporter badge (unlocked by the polar-webhook function). Checkout happens on Polar.
 */
export default function SupportPage() {
  const { t, i18n } = useTranslation();
  const [preset, setPreset] = useState(10);
  // What the player typed in Other, kept as text so 11 can be typed through 1 (Ahmad 2026-12-15).
  const [custom, setCustom] = useState('');
  const usd = custom !== '' ? Math.floor(Number(custom)) || 0 : preset;
  const [monthly, setMonthly] = useState(false);
  const tooLow = !monthly && usd < MIN;
  const theme = useTheme((s) => s.theme);
  const { session } = useAuth();
  const base = monthly ? SUPPORT_MONTHLY_URL : SUPPORT_URL;
  const url = base && !tooLow && checkoutUrl(base, monthly ? null : usd, theme, session?.user.id);
  const money = (n: number) => new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
  const amount = monthly ? money(MONTHLY_PRICE) : money(usd);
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

          {monthly ? (
            <p className="mt-4 rounded-2xl bg-[var(--gold)]/12 p-4 text-center font-game text-2xl font-extrabold ring-1 ring-[var(--gold)]/40" data-testid="monthly-price">
              {t('support.perMonth', { amount: money(MONTHLY_PRICE) })}
            </p>
          ) : (
            <>
              <div className="mt-4 grid grid-cols-4 gap-2 rounded-2xl bg-[var(--gold)]/12 p-3 ring-1 ring-[var(--gold)]/40">
                {PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setPreset(n);
                      setCustom('');
                    }}
                    aria-pressed={custom === '' && preset === n}
                    className={clsx(
                      'h-11 w-full rounded-full font-game text-lg font-extrabold ring-2 transition',
                      custom === '' && preset === n ? 'bg-[var(--gold)] text-[var(--gold-ink)] ring-[var(--gold)]' : 'bg-[var(--panel-solid)] ring-fg/15 hover:ring-[var(--gold)]',
                    )}
                    data-testid={`amount-${n}`}
                  >
                    {money(n)}
                  </button>
                ))}
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={t('support.custom')}
                  placeholder={t('support.custom')}
                  value={custom}
                  onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                  className="h-11 w-full min-w-0 appearance-none rounded-full bg-[var(--input)] px-2 text-center font-game text-lg font-extrabold ring-2 ring-fg/15 [-moz-appearance:textfield] placeholder:text-base placeholder:font-bold focus:outline-none focus:ring-[var(--gold)] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  data-testid="amount-custom"
                />
              </div>
              <p className={clsx('mt-2 text-xs', tooLow ? 'font-bold text-[var(--danger)]' : 'text-[var(--muted)]')} role={tooLow ? 'alert' : undefined} data-testid="amount-hint">
                {tooLow ? t('support.minimum', { min: money(MIN) }) : t('support.pwyw', { min: money(MIN) })}
              </p>
            </>
          )}

          <h3 className="mt-5 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--muted)]">{t('support.getTitle')}</h3>
          <ul className="mt-2 space-y-3">
            {(['badge', 'thanks'] as const).map((k, i) => (
              <li key={k} className="flex gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--gold)]/20 text-lg" aria-hidden>{['💛', '🌍'][i]}</span>
                <span>
                  <span className="block font-game font-extrabold">{t(`support.get.${k}T`)}</span>
                  <span className="block text-sm text-[var(--muted)]">{t(`support.get.${k}`)}</span>
                </span>
              </li>
            ))}
          </ul>

          {url ? (
            <a href={url} target="_blank" rel="noreferrer noopener" className={buttonClass('gold', 'lg', 'mt-5 w-full')} data-testid="support-go">
              {monthly ? t('support.ctaMonthly', { amount }) : t('support.cta', { amount })}
            </a>
          ) : tooLow ? (
            <button type="button" disabled className={buttonClass('gold', 'lg', 'mt-5 w-full')} data-testid="support-go">
              {t('support.cta', { amount })}
            </button>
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
