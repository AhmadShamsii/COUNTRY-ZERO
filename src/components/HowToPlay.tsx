import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog } from './ui';
import { track } from '@/lib/analytics';
import { ScoringGuide } from './ScoringGuide';

type Section = 'rules' | 'scoring';
const Ctx = createContext<{ open: (section?: Section) => void }>({ open: () => undefined });
export const useHowToPlay = () => useContext(Ctx);

/** Five steps a new player can read in under 30 seconds. Keys: howto.v2.s{n}t (title) and howto.v2.s{n} (body). */
const STEPS: { icon: ReactNode; id?: Section }[] = [
  { icon: <Icon d="M4 5h16v11H8l-4 4z M8 9h8 M8 12h5" /> }, // read the clue
  { icon: <Icon d="M5 3l14 8-6 2-2 6z" /> }, // select countries
  { icon: <Icon d="M12 3v12 M6 11l6 6 6-6 M4 21h16" /> }, // eliminate
  { icon: <Icon d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />, id: 'scoring' }, // protect your points
  { icon: <Icon d="M5 21V4 M5 4h11l-2 4 2 4H5" />, id: 'rules' }, // find the last country
];

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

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
    const id = window.setTimeout(() => (section === 'scoring' ? document.querySelector('[data-section="scoring-guide"]') : listRef.current?.querySelector(`[data-section="${section}"]`))?.scrollIntoView({ block: 'center' }), 60);
    return () => window.clearTimeout(id);
  }, [isOpen, section]);
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Dialog open={isOpen} onOpenChange={setOpen} title={t('howto.title')} wide testId="how-to-play">
        <ol ref={listRef} className="space-y-2.5">
          {STEPS.map((step, i) => (
            <li
              key={i}
              data-section={step.id}
              className={`flex items-center gap-4 rounded-2xl p-3 ring-2 ${step.id && step.id === section && section !== 'rules' ? 'bg-[var(--primary)]/10 ring-[var(--primary)]/50' : 'bg-[var(--chip)] ring-transparent'}`}
            >
              <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--primary)] text-[var(--primary-ink)]" aria-hidden>
                {step.icon}
                <span className="cz-num absolute -end-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-[var(--gold)] text-xs text-[var(--gold-ink)]">{i + 1}</span>
              </span>
              <div>
                <h3 className="font-game text-lg font-extrabold leading-tight text-[var(--text)]">{t(`howto.v2.s${i + 1}t`)}</h3>
                <p className="text-sm text-[var(--muted)]">{t(`howto.v2.s${i + 1}`)}</p>
              </div>
            </li>
          ))}
        </ol>
        <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2" data-testid="howto-notes">
          <li className="rounded-2xl bg-[var(--chip)] p-3">
            <span className="font-game font-extrabold">{t('howto.v2.worldT')}</span> <span className="text-[var(--muted)]">{t('howto.v3.world')}</span>
          </li>
          <li className="rounded-2xl bg-[var(--chip)] p-3">
            <span className="font-game font-extrabold">{t('howto.v2.continentsT')}</span> <span className="text-[var(--muted)]">{t('howto.v3.continents')}</span>
          </li>
        </ul>
        <div className={`mt-4 rounded-3xl p-1 ${section === 'scoring' ? 'ring-2 ring-[var(--primary)]/50' : ''}`} data-section="scoring-guide">
          <ScoringGuide />
        </div>
        <div className="mt-5 flex justify-end">
          <Button size="lg" onClick={() => setOpen(false)} data-testid="howto-close">
            {t('howto.gotIt')}
          </Button>
        </div>
      </Dialog>
    </Ctx.Provider>
  );
}
