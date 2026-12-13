/** The game screen: kliminate.com's PlayPage, without routing, tutorial or the site's end-of-game links. */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { api, type AttemptView } from '@/services/api';
import { toAppError } from '@/lib/errors';
import { useGameStore } from '@/store/gameStore';
import { useMapStatus } from '@/features/map/mapStatus';
import { WorldMap } from '@/features/map/WorldMap';
import { Button, Dialog, PageSpinner } from '@/components/ui';
import type { Country } from '@/features/countries/registry';
import { finalRoundSurvivors } from '@/lib/engine/scoring';
import { Hud } from '@/features/game/Hud';
import { QuestionPanel } from '@/features/game/QuestionPanel';
import { RemainingList } from '@/features/game/RemainingList';
import { RoundResultDialog } from '@/features/game/ReviewPanel';
import { DisabledDialog } from '@/features/game/DisabledDialog';
import { setScene, sfx } from '@/lib/audio';
import { Controls } from './Controls';

export function Play({ attempt, onFinished }: { attempt: AttemptView; onFinished: () => void }) {
  const { t } = useTranslation();
  const loaded = useGameStore((s) => s.attempt?.id === attempt.id);
  const phase = useGameStore((s) => s.phase);
  const mapLoading = useMapStatus((s) => s.status === 'loading');
  const selectedCount = useGameStore((s) => s.selected.size);
  const [disabled, setDisabled] = useState<Country | null>(null);
  const [finalWarning, setFinalWarning] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    useGameStore.getState().load(attempt);
    return () => useGameStore.getState().reset();
  }, [attempt]);

  // Background music plays while a round is in progress, as on kliminate.com (results stay quiet).
  const over = useGameStore((s) => s.phase === 'finished' || (!!s.attempt && s.attempt.status !== 'in_progress'));
  useEffect(() => {
    setScene(over ? 'none' : 'game');
    return () => setScene('none');
  }, [over]);

  useEffect(
    () =>
      useGameStore.subscribe((s, prev) => {
        if (s.selected === prev.selected || s.attempt?.id !== prev.attempt?.id) return;
        if (s.selected.size > prev.selected.size) sfx('select');
        else if (s.selected.size < prev.selected.size && s.phase === 'playing') sfx('deselect');
      }),
    [],
  );

  const reload = useCallback(async () => {
    const a = await api.attempt(attempt.id);
    useGameStore.getState().reset();
    if (a.status !== 'in_progress') onFinished();
    else useGameStore.getState().load(a);
  }, [attempt.id, onFinished]);

  const submit = useCallback(async () => {
    const s = useGameStore.getState();
    const cur = s.attempt?.current;
    if (!s.attempt || !cur || s.phase !== 'playing' || s.selected.size === 0) return;
    setSubmitError(null);
    if (cur.is_final) {
      const left = finalRoundSurvivors([...s.active], [...s.selected]);
      if (left !== 1) return setFinalWarning(left);
    }
    const requestId = s.beginSubmit();
    sfx('submit');
    try {
      const res = await api.submitRound(s.attempt.id, cur.round_no, [...s.selected], requestId);
      useGameStore.getState().applyResult(res.outcome, res.attempt);
      if (res.attempt.status === 'in_progress') window.setTimeout(() => sfx(res.outcome.points_lost === 0 ? 'correct' : 'incorrect'), 180);
      else window.setTimeout(() => sfx(res.attempt.status === 'won' ? 'win' : 'lose'), 180);
      setDrawer(false);
    } catch (e) {
      const code = toAppError(e).code;
      useGameStore.getState().submitFailed();
      if (code === 'final_must_leave_one') return setFinalWarning(finalRoundSurvivors([...s.active], [...s.selected]));
      if (code === 'round_out_of_order' || code === 'attempt_finished') {
        setSubmitError(t(`errors.${code}`));
        await reload().catch(() => undefined);
        return;
      }
      setSubmitError(code === 'network' || code === 'unknown' ? t('game.networkError') : t(`errors.${code}`, { defaultValue: t('errors.unknown') }));
    }
  }, [reload, t]);

  const onContinue = () => {
    const a = useGameStore.getState().attempt;
    useGameStore.getState().continueAfterReview();
    if (a && a.status !== 'in_progress') onFinished();
  };

  if (!loaded) return <PageSpinner label={t('game.loadingChallenge')} />;
  const busy = phase === 'submitting';
  const canAct = phase === 'playing' && !mapLoading;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="play">
      <div className="flex items-center border-b border-fg/10 bg-[var(--panel-solid)]">
        <div className="min-w-0 flex-1 [&>div]:border-b-0">
          <Hud />
        </div>
        <div className="shrink-0 pe-2">
          <Controls />
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <WorldMap onDisabled={setDisabled} />
          <QuestionPanel />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex flex-col items-center gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {submitError && (
              <p role="alert" className="pointer-events-auto max-w-md rounded-lg bg-[var(--danger)]/90 px-3 py-1.5 text-center text-xs text-white">
                {submitError}
              </p>
            )}
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl bg-[var(--panel-solid)]/95 p-1.5 pb-2.5 shadow-[0_18px_50px_-20px_rgba(5,15,25,0.55)] ring-1 ring-fg/10 backdrop-blur ">
              <button type="button" className="rounded-xl border border-fg/15 px-2.5 py-1.5 text-sm md:hidden" aria-expanded={drawer} aria-controls="country-drawer" onClick={() => setDrawer((d) => !d)}>
                <span aria-hidden>☰</span> <span className="sr-only">{drawer ? t('game.closeList') : t('game.openList')}</span>
              </button>
              <Button size="sm" className="whitespace-nowrap" variant="secondary" onClick={() => useGameStore.getState().clear()} disabled={!selectedCount || !canAct}>
                {t('game.clear')}
              </Button>
              <Button size="sm" className="whitespace-nowrap" onClick={() => void submit()} disabled={!selectedCount || !canAct}>
                {busy ? t('game.submitting') : t('game.submit')}
                {selectedCount > 0 && !busy && <span className="rounded-full bg-fg/10 px-2 py-0.5 text-xs tabular-nums">{selectedCount}</span>}
              </Button>
            </div>
          </div>
        </div>
        <aside
          className={clsx(
            'z-30 flex min-h-0 flex-col border-fg/10 bg-[var(--panel-solid)]',
            'md:static md:flex md:w-[340px] md:border-s',
            drawer ? 'absolute inset-x-0 bottom-0 top-[15%] flex rounded-t-2xl border-t shadow-2xl' : 'hidden',
          )}
          aria-label={t('game.remainingTitle')}
          id="country-drawer"
        >
          <div className="flex justify-center py-1.5 md:hidden">
            <button type="button" className="rounded-full px-4 py-1 text-xs text-[var(--muted)]" onClick={() => setDrawer(false)}>
              ▾ {t('game.closeList')}
            </button>
          </div>
          <div className="min-h-0 flex-1 pb-20 md:pb-0">
            <RemainingList />
          </div>
        </aside>
      </div>
      <RoundResultDialog onContinue={onContinue} />
      <DisabledDialog country={disabled} onClose={() => setDisabled(null)} />
      <Dialog open={finalWarning !== null} onOpenChange={(o) => !o && setFinalWarning(null)} title={t('final.title')}>
        <p className="text-sm leading-relaxed">{t('final.body')}</p>
        {finalWarning !== null && <p className="mt-2 text-sm text-[var(--gold)]">{finalWarning === 0 ? t('final.none') : t('final.many', { count: finalWarning })}</p>}
        <p className="mt-2 text-xs text-[var(--muted)]">{t('final.noPenalty')}</p>
        <div className="mt-5 flex justify-end">
          <Button onClick={() => setFinalWarning(null)} autoFocus>
            {t('final.review')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
