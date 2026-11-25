import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { useMapStatus } from '@/features/map/mapStatus';
import { localized } from '@/utils/format';
import { sfx } from '@/lib/audio';
import { Badge } from '@/components/ui';
import { GlossaryText } from './GlossaryText';

const prefersReducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const CHAR_MS = 24;

/**
 * The round's statement. It slides in from the top and types itself out (with an optional
 * typing sound). With reduced motion it appears at once. Screen readers get the full
 * sentence immediately. It stays hidden until the map has loaded.
 */
export function QuestionPanel() {
  const { t, i18n } = useTranslation();
  const a = useGameStore((s) => s.attempt);
  const phase = useGameStore((s) => s.phase);
  const mapLoading = useMapStatus((s) => s.status === 'loading');
  const cur = a?.current;
  const last = a?.history[a.history.length - 1];
  const round = phase === 'review' || phase === 'finished' || !cur ? last : cur;
  const text = round ? localized(round.statement_i18n, round.statement, i18n.language) : '';
  const key = `${a?.id}:${round?.round_no}:${i18n.language}`;
  const [shown, setShown] = useState(0);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (mapLoading || !text) return;
    if (useGameStore.getState().phase === 'playing') sfx('reveal');
    if (prefersReducedMotion()) {
      setShown(text.length);
      return;
    }
    setShown(0);
    let i = 0;
    timer.current = window.setInterval(() => {
      i += 1;
      setShown(i);
      if (i % 2 === 0 && text[i - 1] !== ' ') sfx('type');
      if (i >= text.length && timer.current) window.clearInterval(timer.current);
    }, CHAR_MS);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mapLoading]);

  if (!a || !round) return null;
  const typing = shown < text.length;
  const isFinal = phase === 'playing' && !!cur?.is_final;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center px-2 pt-2 sm:px-3 sm:pt-3">
      {mapLoading ? (
        <div className="h-16 w-full max-w-2xl animate-pulse rounded-2xl bg-[var(--panel)]" aria-label={t('game.mapLoading')} data-testid="statement-pending" />
      ) : (
        <section
          key={key}
          className={`cz-drop pointer-events-auto w-full max-w-2xl rounded-2xl bg-[var(--panel-solid)]/95 px-3 py-2 shadow-[0_18px_50px_-20px_rgba(5,15,25,0.5)] ring-1 backdrop-blur sm:rounded-3xl sm:px-5 sm:py-3 ${isFinal ? 'ring-2 ring-[var(--gold)]' : 'ring-fg/10'}`}
          aria-labelledby="statement-heading"
          onClick={() => typing && setShown(text.length)}
          data-testid="question-panel"
        >
          <div className="mb-0.5 flex flex-wrap items-center gap-2 text-[10px] sm:mb-1 sm:text-[11px] text-[var(--muted)]">
            <span id="statement-heading" className={isFinal ? 'rounded-full bg-[var(--gold)] px-2 py-0.5 font-extrabold uppercase tracking-wider text-[var(--gold-ink)]' : 'font-bold uppercase tracking-wider text-[var(--primary)]'}>
              {isFinal ? t('game.finalRound') : t('game.round', { current: round.round_no, total: a.round_count })}
            </span>
            <Badge>{t(`categories.${round.category_id}`, { defaultValue: round.category_id })}</Badge>
            <span aria-label={t('game.difficulty', { n: round.difficulty })} title={t('game.difficulty', { n: round.difficulty })}>
              {'●'.repeat(round.difficulty)}
              <span className="opacity-30">{'●'.repeat(Math.max(0, 5 - round.difficulty))}</span>
            </span>
          </div>
          <p className="font-game text-[15px] font-extrabold leading-snug text-[var(--text)] sm:text-2xl" data-testid="statement">
            <span className="sr-only" aria-live="polite">
              {t('game.statementLabel')}: {text}
            </span>
            {typing ? (
              <span aria-hidden>
                {text.slice(0, shown)}
                <span className="cz-caret">▍</span>
                {/* Reserve the full sentence's space so the panel does not grow while typing. */}
                <span className="invisible">{text.slice(shown)}</span>
              </span>
            ) : (
              // Hard words are underlined once the sentence has finished typing; tapping one shows its meaning.
              <GlossaryText text={text} glossary={round.glossary} />
            )}
          </p>
          {isFinal && <p className="mt-1 text-xs text-[var(--gold)]">{t('game.finalHint')}</p>}
          {!typing && (round.glossary?.length ?? 0) > 0 && <p className="mt-1 text-[11px] text-[var(--muted)]">{t('game.glossaryHint')}</p>}
        </section>
      )}
    </div>
  );
}
