import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import type { AttemptView } from '@/services/api';
import { Button } from '@/components/ui';
import { Flag } from '@/components/Flag';
import { countryName } from '@/features/countries/registry';
import { modeLabel } from '@/features/challenges/shared';
import { roundStrip } from '@/features/game/shareCard';
import { sfx } from '@/lib/audio';

/** End of a practice replay: result, the round squares, the hidden country, and "practice again". Nothing is saved. */
export function PracticeDone({ a, sourceId, onAgain }: { a: AttemptView; sourceId: string; onAgain: () => void }) {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const won = a.status === 'won';
  useEffect(() => sfx(won ? 'win' : 'lose'), [won]);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="practice-done" className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-[var(--overlay)] p-3 backdrop-blur-md" data-testid="practice-done" data-outcome={won ? 'win' : 'loss'}>
      <div className={clsx('cz-pop my-auto w-full max-w-md rounded-[1.75rem] bg-[var(--panel-solid)] px-5 pb-5 pt-6 text-center ring-4', won ? 'ring-[var(--gold)]' : 'ring-fg/15')}>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--muted)]">
          {t('practice.label')} · {modeLabel(t, a.mode, a.continent)}
        </p>
        <h2 id="practice-done" className={clsx('mt-1 font-display', won ? 'text-4xl text-[var(--gold)]' : 'text-3xl')}>
          {won ? t('outcome.win') : t('outcome.reached', { round: a.history.length, rounds: a.round_count })}
        </h2>
        <p className="mt-2 text-xl tracking-wider sm:text-2xl">{roundStrip(a)}</p>
        <p className="mt-1 text-sm text-[var(--muted)]">{t('practice.notCounted')}</p>
        {a.hidden_country_id && (
          <div className="mt-3 flex items-center justify-center gap-3 rounded-2xl bg-[var(--chip)] px-3 py-2">
            <Flag id={a.hidden_country_id} size={48} className="rounded" eager />
            <div className="text-start">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('outcome.hiddenWas')}</p>
              <p className="font-game text-xl font-black">{countryName(a.hidden_country_id, i18n.language)}</p>
            </div>
          </div>
        )}
        <div className="mt-5 grid gap-2">
          <Button size="lg" onClick={onAgain} autoFocus data-testid="practice-again">
            <span aria-hidden>↻</span> {t('practice.again')}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => nav(`/results/${sourceId}`)} data-testid="practice-results">
              {t('practice.backToResult')}
            </Button>
            <Button variant="outline" onClick={() => nav('/')}>
              {t('outcome.home')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
