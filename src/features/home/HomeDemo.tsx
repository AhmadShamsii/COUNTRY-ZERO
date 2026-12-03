import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { Flag } from '@/components/Flag';
import { countryName } from '@/features/countries/registry';

/** The 5-second loop: two rounds clear four countries and the hidden one is left standing. */
const LOOP_MS = 5000;
const STEPS = [
  { at: 0, q: 'home.demo.q1' },
  { at: 2500, q: 'home.demo.q2' },
] as const;
/** When each country is eliminated (ms into the loop); the hidden country never is. */
const OUT: Record<string, number> = { JPN: 900, ISL: 1400, MDG: 1900, KEN: 3300 };
const COUNTRIES = ['JPN', 'KEN', 'ISL', 'BRA', 'MDG'];
const HIDDEN = 'BRA';
const WIN_AT = 4000;

function useLoopTime() {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [t, setT] = useState(reduce ? LOOP_MS - 1 : 0);
  useEffect(() => {
    if (reduce) return;
    const t0 = performance.now();
    const id = window.setInterval(() => setT((performance.now() - t0) % LOOP_MS), 100);
    return () => window.clearInterval(id);
  }, [reduce]);
  return t;
}

/** A short, silent demo of one game on the home page, so a new visitor sees how to play before pressing Play. */
export function HomeDemo() {
  const { t, i18n } = useTranslation();
  const time = useLoopTime();
  const step = [...STEPS].reverse().find((s) => time >= s.at)!;
  const won = time >= WIN_AT;
  return (
    <div className="mt-4 rounded-2xl bg-[var(--panel-solid)]/85 px-3 py-2.5 ring-1 ring-fg/10 sm:mt-5" aria-label={t('home.demo.label')} role="img" data-testid="home-demo">
      <p className="font-game text-sm font-extrabold" aria-hidden>
        <span className="text-[var(--muted)]">{t('home.demo.round', { n: step === STEPS[0] ? 1 : 2 })} · </span>
        {won ? <span className="text-[var(--teal)]">{t('home.demo.win')}</span> : t(step.q)}
      </p>
      <ul className="mt-2 flex flex-wrap gap-1.5" aria-hidden>
        {COUNTRIES.map((id) => {
          const out = OUT[id] !== undefined && time >= OUT[id];
          const hidden = id === HIDDEN && won;
          return (
            <li
              key={id}
              className={clsx(
                'flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ring-1 transition-all duration-300',
                out && 'scale-95 bg-[var(--danger)]/10 text-[var(--muted)] line-through opacity-60 ring-[var(--danger)]/30',
                hidden && 'scale-110 bg-[var(--teal)]/20 text-[var(--teal)] ring-2 ring-[var(--teal)]',
                !out && !hidden && 'bg-fg/5 ring-fg/10',
              )}
            >
              <Flag id={id} size={16} eager />
              {countryName(id, i18n.language)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
