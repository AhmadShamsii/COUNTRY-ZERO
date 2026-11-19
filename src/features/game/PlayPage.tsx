import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { api } from '@/services/api';
import { toAppError } from '@/lib/errors';
import { useGameStore } from '@/store/gameStore';
import { useMapStatus } from '@/features/map/mapStatus';
import { WorldMap } from '@/features/map/WorldMap';
import { CountryList } from '@/features/countries/CountryList';
import { Button, Dialog, ErrorBox, PageSpinner } from '@/components/ui';
import type { Country } from '@/features/countries/registry';
import { Hud } from './Hud';
import { ReviewPanel } from './ReviewPanel';
import { DisabledDialog } from './DisabledDialog';

export default function PlayPage() {
  const { attemptId = '' } = useParams();
  const { t } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['attempt', attemptId], queryFn: () => api.attempt(attemptId), staleTime: Infinity });
  const loaded = useGameStore((s) => s.attempt?.id === attemptId);
  const phase = useGameStore((s) => s.phase);
  const mapLoading = useMapStatus((s) => s.status === 'loading');
  const selectedCount = useGameStore((s) => s.selected.size);
  const [disabled, setDisabled] = useState<Country | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);

  // Load the server state into the store once per attempt.
  useEffect(() => {
    if (!q.data) return;
    // Only redirect when opening an already-finished attempt; a game that just ended shows its review first.
    if (q.data.status !== 'in_progress' && useGameStore.getState().attempt?.id !== q.data.id) {
      nav(`/results/${q.data.id}`, { replace: true });
      return;
    }
    if (useGameStore.getState().attempt?.id !== q.data.id) useGameStore.getState().load(q.data);
  }, [q.data, nav]);

  useEffect(() => {
    // Test-only hook (compiled out unless VITE_E2E_HOOKS=1): lets E2E tests select many countries quickly.
    if (import.meta.env.VITE_E2E_HOOKS === '1') (window as unknown as { __czGame?: unknown }).__czGame = { toggle: (id: string) => useGameStore.getState().toggle(id) };
    return () => useGameStore.getState().reset();
  }, []);

  const reload = useCallback(async () => {
    const a = await api.attempt(attemptId);
    qc.setQueryData(['attempt', attemptId], a);
    useGameStore.getState().reset();
    if (a.status !== 'in_progress') nav(`/results/${a.id}`, { replace: true });
    else useGameStore.getState().load(a);
  }, [attemptId, nav, qc]);

  const submit = useCallback(async () => {
    const s = useGameStore.getState();
    if (!s.attempt?.current || s.phase !== 'playing') return;
    setConfirmEmpty(false);
    setSubmitError(null);
    const requestId = s.beginSubmit();
    try {
      const res = await api.submitRound(s.attempt.id, s.attempt.current.round_no, [...s.selected], requestId);
      useGameStore.getState().applyResult(res.outcome, res.attempt);
      qc.setQueryData(['attempt', attemptId], res.attempt);
      setDrawer(false);
    } catch (e) {
      const code = toAppError(e).code;
      if (code === 'round_out_of_order' || code === 'attempt_finished') {
        setSubmitError(t(`errors.${code}`));
        await reload().catch(() => undefined);
        return;
      }
      useGameStore.getState().submitFailed();
      setSubmitError(code === 'network' || code === 'unknown' ? t('game.networkError') : t(`errors.${code}`, { defaultValue: t('errors.unknown') }));
    }
  }, [attemptId, qc, reload, t]);

  const onSubmitClick = () => (selectedCount === 0 ? setConfirmEmpty(true) : void submit());

  const onContinue = () => {
    const a = useGameStore.getState().attempt;
    useGameStore.getState().continueAfterReview();
    if (a && a.status !== 'in_progress') {
      void qc.invalidateQueries({ queryKey: ['home'] });
      nav(`/results/${a.id}`);
    }
  };

  if (q.isLoading || (!loaded && !q.error)) return <PageSpinner label={t('game.loadingChallenge')} />;
  if (q.error) return <div className="p-6"><ErrorBox error={q.error} onRetry={() => q.refetch()} /></div>;

  const busy = phase === 'submitting';
  const review = phase === 'review';

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="play">
      <Hud />
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <WorldMap onDisabled={setDisabled} />
          {review && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-end justify-center p-3 md:items-center md:justify-start">
              <div className="pointer-events-auto max-h-[70%] w-full max-w-md md:max-h-[85%]">
                <ReviewPanel onContinue={onContinue} />
              </div>
            </div>
          )}
        </div>
        <aside
          className={clsx(
            'z-30 flex min-h-0 flex-col border-white/10 bg-[var(--panel-solid)]',
            'md:static md:flex md:w-[340px] md:border-s',
            drawer ? 'absolute inset-x-0 bottom-0 top-[18%] flex rounded-t-2xl border-t shadow-2xl' : 'hidden',
          )}
          aria-label={t('game.listTitle')}
          id="country-drawer"
        >
          <div className="flex justify-center py-1.5 md:hidden">
            <button type="button" className="rounded-full px-4 py-1 text-xs text-[var(--muted)]" onClick={() => setDrawer(false)}>
              ▾ {t('game.closeList')}
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <CountryList onDisabled={setDisabled} />
          </div>
        </aside>
      </div>
      <div className="flex items-center gap-2 border-t border-white/10 bg-[var(--panel-solid)] px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          className="rounded-lg border border-white/15 px-3 py-2 text-sm md:hidden"
          aria-expanded={drawer}
          aria-controls="country-drawer"
          onClick={() => setDrawer((d) => !d)}
          data-testid="toggle-list"
        >
          ☰ {drawer ? t('game.closeList') : t('game.openList')}
        </button>
        <span className="text-sm text-[var(--muted)]" aria-live="polite" data-testid="selected-count">
          {t('game.selected', { count: selectedCount })}
        </span>
        {submitError && (
          <span role="alert" className="hidden truncate text-xs text-[#ff8fa6] sm:inline">
            {submitError}
          </span>
        )}
        <div className="ms-auto flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => useGameStore.getState().clear()} disabled={!selectedCount || phase !== 'playing'} data-testid="clear-btn">
            {t('game.clear')}
          </Button>
          <Button onClick={onSubmitClick} disabled={phase !== 'playing' || mapLoading} data-testid="submit-btn">
            {busy ? t('game.submitting') : t('game.submit')}
          </Button>
        </div>
      </div>
      {submitError && (
        <p role="alert" className="bg-[var(--danger)]/15 px-3 py-1 text-xs text-[#ff8fa6] sm:hidden">
          {submitError}
        </p>
      )}
      <DisabledDialog country={disabled} onClose={() => setDisabled(null)} />
      <Dialog open={confirmEmpty} onOpenChange={setConfirmEmpty} title={t('game.submit')} testId="confirm-empty">
        <p className="text-sm">{t('game.confirmEmpty')}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmEmpty(false)}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submit()} data-testid="confirm-empty-yes">
            {t('game.submit')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
