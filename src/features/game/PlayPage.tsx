import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { track } from '@/lib/analytics';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { api } from '@/services/api';
import { toAppError } from '@/lib/errors';
import { useGameStore } from '@/store/gameStore';
import { useMapStatus } from '@/features/map/mapStatus';
import { WorldMap } from '@/features/map/WorldMap';
import { Button, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import type { Country } from '@/features/countries/registry';
import { finalRoundSurvivors } from '@/lib/engine/scoring';
import { Hud } from './Hud';
import { QuestionPanel } from './QuestionPanel';
import { RemainingList } from './RemainingList';
import { RoundResultDialog } from './ReviewPanel';
import { DisabledDialog } from './DisabledDialog';
import { GameOutcome } from './outcome';
import { sfx } from '@/lib/audio';
import { TUTORIAL_ID, tutorialApi } from '@/features/tutorial/tutorial';
import { TutorialCoach, TutorialDone } from '@/features/tutorial/TutorialOverlay';
import { practiceApi, practiceId } from '@/features/practice/practice';
import { PracticeDone } from '@/features/practice/PracticeDone';

/**
 * The game screen. With `tutorial`, it plays the local tutorial game; with `practice`, a local replay of a puzzle the
 * player already finished (nothing is saved). Otherwise a server attempt.
 */
export default function PlayPage({ tutorial = false, practice = false }: { tutorial?: boolean; practice?: boolean }) {
  const params = useParams();
  const local = tutorial || practice;
  const sourceId = params.attemptId ?? '';
  const attemptId = tutorial ? TUTORIAL_ID : practice ? practiceId(sourceId) : sourceId;
  const { t } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: tutorial ? ['tutorial-attempt'] : practice ? ['practice-attempt', sourceId] : ['attempt', attemptId],
    queryFn: tutorial ? async () => tutorialApi.start() : practice ? () => practiceApi.start(sourceId) : () => api.attempt(attemptId),
    staleTime: Infinity,
    gcTime: local ? 0 : undefined,
    retry: practice ? false : undefined,
  });
  const loaded = useGameStore((s) => s.attempt?.id === attemptId);
  const phase = useGameStore((s) => s.phase);
  const mapLoading = useMapStatus((s) => s.status === 'loading');
  const selectedCount = useGameStore((s) => s.selected.size);
  const [disabled, setDisabled] = useState<Country | null>(null);
  const [finalWarning, setFinalWarning] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);

  // Load the server state into the store once per attempt.
  useEffect(() => {
    if (!q.data) return;
    // Only redirect when opening an already-finished attempt; a game that just ended shows its review first.
    if (!local && q.data.status !== 'in_progress' && useGameStore.getState().attempt?.id !== q.data.id) {
      nav(`/results/${q.data.id}`, { replace: true });
      return;
    }
    if (useGameStore.getState().attempt?.id !== q.data.id) useGameStore.getState().load(q.data);
  }, [q.data, nav, local]);

  // Selection sounds: one cue per change (a bulk clear plays a single deselect).
  useEffect(
    () =>
      useGameStore.subscribe((s, prev) => {
        if (s.selected === prev.selected || s.attempt?.id !== prev.attempt?.id) return;
        if (s.selected.size > prev.selected.size) sfx('select');
        else if (s.selected.size < prev.selected.size && s.phase === 'playing') sfx('deselect');
      }),
    [],
  );

  useEffect(() => {
    // Test-only hook (compiled out unless VITE_E2E_HOOKS=1): lets E2E tests select many countries quickly.
    if (import.meta.env.VITE_E2E_HOOKS === '1') (window as unknown as { __czGame?: unknown }).__czGame = { toggle: (id: string) => useGameStore.getState().toggle(id) };
    return () => useGameStore.getState().reset();
  }, []);

  const reload = useCallback(async () => {
    if (local) return;
    const a = await api.attempt(attemptId);
    qc.setQueryData(['attempt', attemptId], a);
    useGameStore.getState().reset();
    if (a.status !== 'in_progress') nav(`/results/${a.id}`, { replace: true });
    else useGameStore.getState().load(a);
  }, [attemptId, nav, qc, local]);

  const submit = useCallback(async () => {
    const s = useGameStore.getState();
    const cur = s.attempt?.current;
    if (!s.attempt || !cur || s.phase !== 'playing' || s.selected.size === 0) return;
    setSubmitError(null);
    // Final round: exactly one country must remain. Checked here for a friendly message and again on the server.
    if (cur.is_final) {
      const left = finalRoundSurvivors([...s.active], [...s.selected]);
      if (left !== 1) return setFinalWarning(left);
    }
    const requestId = s.beginSubmit();
    sfx('submit');
    try {
      const res = tutorial
        ? tutorialApi.submit(cur.round_no, [...s.selected])
        : practice
          ? practiceApi.submit(cur.round_no, [...s.selected])
          : await api.submitRound(s.attempt.id, cur.round_no, [...s.selected], requestId);
      useGameStore.getState().applyResult(res.outcome, res.attempt);
      // The end-of-game screen plays its own win/loss sound.
      if (res.attempt.status === 'in_progress') window.setTimeout(() => sfx(res.outcome.points_lost === 0 ? 'correct' : 'incorrect'), 180);
      if (!local) {
        qc.setQueryData(['attempt', attemptId], res.attempt);
        track('round_completed', { round: cur.round_no, points_lost: res.outcome.points_lost, kind: res.attempt.kind, final: res.attempt.status !== 'in_progress' });
        // A finished game may have unlocked badges (decided on the server); the popup shows after the game screen.
        if (res.attempt.status !== 'in_progress') {
          void qc.invalidateQueries({ queryKey: ['achievements'] });
          void qc.invalidateQueries({ queryKey: ['my-profile'] });
          void qc.invalidateQueries({ queryKey: ['my-history'] });
        }
      }
      setDrawer(false);
    } catch (e) {
      const code = toAppError(e).code;
      useGameStore.getState().submitFailed();
      if (code === 'final_must_leave_one') {
        setFinalWarning(finalRoundSurvivors([...s.active], [...s.selected]));
        return;
      }
      if (code === 'round_out_of_order' || code === 'attempt_finished') {
        setSubmitError(t(`errors.${code}`));
        await reload().catch(() => undefined);
        return;
      }
      setSubmitError(code === 'network' || code === 'unknown' ? t('game.networkError') : t(`errors.${code}`, { defaultValue: t('errors.unknown') }));
    }
  }, [attemptId, qc, reload, t, tutorial, practice, local]);

  const onContinue = () => {
    const a = useGameStore.getState().attempt;
    useGameStore.getState().continueAfterReview();
    if (a && a.status !== 'in_progress') {
      void qc.invalidateQueries({ queryKey: ['home'] });
      nav(`/results/${a.id}`);
    }
  };
  // Leaving the end-of-game screen: settle the store first, then go where the player chose.
  const leave = (to: string | (() => void)) => {
    const a = useGameStore.getState().attempt;
    useGameStore.getState().continueAfterReview();
    if (a) qc.setQueryData(['attempt', a.id], a);
    void qc.invalidateQueries({ queryKey: ['home'] });
    if (typeof to === 'string') nav(to);
    else to();
  };
  const finishedAttempt = useGameStore((s) => (s.phase === 'review' && s.attempt && s.attempt.status !== 'in_progress' ? s.attempt : null));

  if (q.error) return <div className="p-6"><ErrorBox error={q.error} onRetry={() => q.refetch()} /></div>;
  if (q.isLoading || !loaded) return <PageSpinner label={t('game.loadingChallenge')} />;

  const busy = phase === 'submitting';
  const canAct = phase === 'playing' && !mapLoading;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="play">
      <Hud />
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <WorldMap onDisabled={setDisabled} />
          <QuestionPanel />
          {tutorial && <TutorialCoach />}
          {/* Bottom-center actions, over the map. */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex flex-col items-center gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {submitError && (
              <p role="alert" className="pointer-events-auto max-w-md rounded-lg bg-[var(--danger)]/90 px-3 py-1.5 text-center text-xs text-white">
                {submitError}
              </p>
            )}
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl bg-[var(--panel-solid)]/95 p-1.5 pb-2.5 sm:gap-2 sm:rounded-3xl sm:p-2 sm:pb-3 shadow-[0_18px_50px_-20px_rgba(5,15,25,0.55)] ring-1 ring-fg/10 backdrop-blur">
              <button
                type="button"
                className="rounded-xl border border-fg/15 px-2.5 py-1.5 text-sm md:hidden"
                aria-expanded={drawer}
                aria-controls="country-drawer"
                onClick={() => setDrawer((d) => !d)}
                data-testid="toggle-list"
              >
                <span aria-hidden>☰</span> <span className="sr-only">{drawer ? t('game.closeList') : t('game.openList')}</span>
              </button>
              <Button size="sm" className="whitespace-nowrap sm:min-h-13 sm:px-7 sm:py-3 sm:text-lg" variant="secondary" onClick={() => useGameStore.getState().clear()} disabled={!selectedCount || !canAct} data-testid="clear-btn">
                {t('game.clear')}
              </Button>
              <Button size="sm" className="whitespace-nowrap sm:min-h-13 sm:px-7 sm:py-3 sm:text-lg" onClick={() => void submit()} disabled={!selectedCount || !canAct} data-testid="submit-btn">
                {busy ? t('game.submitting') : t('game.submit')}
                {selectedCount > 0 && !busy && (
                  <span className="rounded-full bg-fg/10 px-2 py-0.5 text-xs tabular-nums" data-testid="selected-count">
                    {selectedCount}
                  </span>
                )}
              </Button>
            </div>
          </div>
        </div>
        <aside
          className={clsx(
            'z-30 flex min-h-0 flex-col border-fg/10 bg-[var(--panel-solid)]',
            'md:static md:flex md:w-[380px] md:border-s',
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
          {/* On phones the action bar floats over the drawer, so the list keeps room for it. */}
          <div className="min-h-0 flex-1 pb-20 md:pb-0">
            <RemainingList />
          </div>
        </aside>
      </div>
      {finishedAttempt && tutorial ? (
        <TutorialDone a={finishedAttempt} />
      ) : finishedAttempt && practice ? (
        <PracticeDone
          a={finishedAttempt}
          sourceId={sourceId}
          onAgain={() => {
            useGameStore.getState().reset();
            void q.refetch();
          }}
        />
      ) : finishedAttempt ? (
        <GameOutcome a={finishedAttempt} onDetails={() => leave(`/results/${finishedAttempt.id}?details=1`)} onHome={() => leave('/')} onPlayAnother={(run) => leave(run)} />
      ) : (
        <RoundResultDialog onContinue={onContinue} />
      )}
      <DisabledDialog country={disabled} onClose={() => setDisabled(null)} />
      <Dialog open={finalWarning !== null} onOpenChange={(o) => !o && setFinalWarning(null)} title={t('final.title')} testId="final-round-dialog">
        <p className="text-sm leading-relaxed">{t('final.body')}</p>
        {finalWarning !== null && (
          <p className="mt-2 text-sm text-[var(--gold)]" data-testid="final-left">
            {finalWarning === 0 ? t('final.none') : t('final.many', { count: finalWarning })}
          </p>
        )}
        <p className="mt-2 text-xs text-[var(--muted)]">{t('final.noPenalty')}</p>
        <div className="mt-5 flex justify-end">
          <Button onClick={() => setFinalWarning(null)} autoFocus data-testid="final-review">
            {t('final.review')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
