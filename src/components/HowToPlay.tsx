import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog } from './ui';
import { track } from '@/lib/analytics';

const Ctx = createContext<{ open: () => void }>({ open: () => undefined });
export const useHowToPlay = () => useContext(Ctx);

const ICONS = ['🎯', '📜', '🖱️', '🌫️', '➖', '🏆', '💥', '📅', '🗓️', '⏳'];

export function HowToPlayProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [isOpen, setOpen] = useState(false);
  const open = useCallback(() => {
    setOpen(true);
    track('how_to_play_opened');
  }, []);
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Dialog open={isOpen} onOpenChange={setOpen} title={t('howto.title')} wide testId="how-to-play">
        <ol className="grid gap-3 sm:grid-cols-2">
          {ICONS.map((icon, i) => (
            <li key={i} className="flex gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--coral)]/15 text-lg" aria-hidden>
                {icon}
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--text)]">
                  {i + 1}. {t(`howto.s${i + 1}t`)}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">{t(`howto.s${i + 1}`)}</p>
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
