import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useGameStore } from '@/store/gameStore';
import { useMapStatus } from '@/features/map/mapStatus';
import { mapController } from '@/features/map/WorldMap';
import { countryName } from '@/features/countries/registry';
import { api, type AttemptView } from '@/services/api';
import { Button } from '@/components/ui';
import { usePlayGate } from '@/features/challenges/shared';
import { setTutorialStatus, tutorialApi } from './tutorial';

/** Coach marks for the practice game: an arrow on a country to tap, then an arrow to the Eliminate button. */
export function TutorialCoach() {
  const { t, i18n } = useTranslation();
  const phase = useGameStore((s) => s.phase);
  const round = useGameStore((s) => s.attempt?.current?.round_no ?? 0);
  const selected = useGameStore((s) => s.selected);
  const ready = useMapStatus((s) => s.status === 'ready');
  const answers = tutorialApi.answers(round);
  const target = round === 1 ? answers.find((id) => !selected.has(id)) : undefined;
  const [pt, setPt] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!target || !ready) return setPt(null);
    const tick = () => setPt(mapController.project(target));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [target, ready]);

  if (phase !== 'playing' || !ready) return null;
  const pointToSubmit = selected.size > 0 && (round !== 1 || !target);
  const msg =
    round === 1
      ? target
        ? t('tutorial.tapCountry', { country: countryName(target, i18n.language) })
        : t('tutorial.tapEliminate')
      : round === 2
        ? selected.size
          ? t('tutorial.whenDone')
          : t('tutorial.ownTurn')
        : t('tutorial.final');

  return (
    <>
      {pt && (
        <div aria-hidden className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full" style={{ left: pt.x, top: pt.y - 6 }} data-testid="coach-arrow">
          <div className="cz-bounce text-4xl drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]">👇</div>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-24 z-40 flex flex-col items-center gap-1 px-4 sm:bottom-28">
        <p role="status" className="max-w-sm rounded-2xl bg-[var(--text)] px-4 py-2.5 text-center text-sm font-bold text-[var(--bg)] shadow-xl" data-testid="coach-tip">
          {msg}
        </p>
        {pointToSubmit && (
          <span aria-hidden className="cz-bounce text-3xl" data-testid="coach-submit-arrow">
            👇
          </span>
        )}
      </div>
    </>
  );
}

/** End of the practice game: straight into today's puzzle. */
export function TutorialDone({ a }: { a: AttemptView }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const gate = usePlayGate();
  const won = a.status === 'won';
  useEffect(() => setTutorialStatus('done'), []);
  const playDaily = async () => {
    try {
      const h = await qc.fetchQuery({ queryKey: ['home'], queryFn: api.home, staleTime: 0 });
      if (h.next && !h.next.block_reason && !h.cooldown_until) return gate.startDaily(h.next.challenge_id);
    } catch {
      /* fall back to the lobby */
    }
    nav('/');
  };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="tutorial-done" className="fixed inset-0 z-[60] grid place-items-center bg-[var(--overlay)] p-4 backdrop-blur-md" data-testid="tutorial-done">
      <div className="cz-pop w-full max-w-md rounded-[2rem] bg-[var(--panel-solid)] px-6 pb-6 pt-7 text-center ring-4 ring-[var(--gold)]">
        <p className="text-5xl" aria-hidden>
          {won ? '🎉' : '👍'}
        </p>
        <h2 id="tutorial-done" className="mt-2 font-display text-4xl text-[var(--gold)]">
          {won ? t('tutorial.wonTitle') : t('tutorial.lostTitle')}
        </h2>
        <p className="mt-2 text-sm text-[var(--muted)]">{t('tutorial.doneBody')}</p>
        <div className="mt-6 grid gap-2">
          <Button size="xl" onClick={() => void playDaily()} disabled={!!gate.busy} autoFocus data-testid="tutorial-play-daily">
            {gate.busy && <span className="cz-spinner" aria-hidden />}
            {t('tutorial.playDaily')}
          </Button>
          <Button variant="outline" onClick={() => nav('/')}>
            {t('outcome.home')}
          </Button>
          {gate.error && (
            <p role="alert" className="text-sm font-semibold text-[var(--danger)]">
              {gate.error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
