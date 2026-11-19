import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog } from './ui';
import { track } from '@/lib/analytics';
import { STARTING_POINTS } from '@/lib/engine/scoring';

type Section = 'rules' | 'scoring';
const Ctx = createContext<{ open: (section?: Section) => void }>({ open: () => undefined });
export const useHowToPlay = () => useContext(Ctx);

/** Every rule of the game, in play order. Keys: howto.s{n}t (title) and howto.s{n} (body). */
const STEPS: { icon: string; id?: Section }[] = [
  { icon: '🎯' }, // objective
  { icon: '📜' }, // statements
  { icon: '🖱️' }, // selecting
  { icon: '🌫️' }, // missed countries are eliminated too
  { icon: '➖', id: 'scoring' }, // scoring
  { icon: '🏁' }, // final round
  { icon: '🏆' }, // win and loss
  { icon: '📅' }, // world daily
  { icon: '⏳' }, // cooldown
  { icon: '🗓️' }, // archive
  { icon: '🧭' }, // continents
  { icon: '👤' }, // guests and accounts
  { icon: '🚩' }, // reporting
];

export function HowToPlayProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [isOpen, setOpen] = useState(false);
  const [section, setSection] = useState<Section>('rules');
  const listRef = useRef<HTMLOListElement>(null);
  const open = useCallback((s: Section = 'rules') => {
    setSection(s);
    setOpen(true);
    track('how_to_play_opened');
  }, []);
  useEffect(() => {
    if (!isOpen || section === 'rules') return;
    const id = window.setTimeout(() => listRef.current?.querySelector(`[data-section="${section}"]`)?.scrollIntoView({ block: 'center' }), 60);
    return () => window.clearTimeout(id);
  }, [isOpen, section]);
  const vars = { world: STARTING_POINTS.world, continent: STARTING_POINTS.continent };
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Dialog open={isOpen} onOpenChange={setOpen} title={t('howto.title')} wide="xl" testId="how-to-play">
        <ol ref={listRef} className="grid gap-3 sm:grid-cols-2">
          {STEPS.map((step, i) => (
            <li
              key={i}
              data-section={step.id}
              className={`flex gap-3 rounded-xl border bg-white/[0.03] p-3 ${step.id && step.id === section ? 'border-[var(--coral)]/60' : 'border-white/10'}`}
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--coral)]/15 text-lg" aria-hidden>
                {step.icon}
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--text)]">
                  {i + 1}. {t(`howto.s${i + 1}t`)}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">{t(`howto.s${i + 1}`, vars)}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex justify-end">
          <Button onClick={() => setOpen(false)}>{t('howto.gotIt')}</Button>
        </div>
      </Dialog>
    </Ctx.Provider>
  );
}
