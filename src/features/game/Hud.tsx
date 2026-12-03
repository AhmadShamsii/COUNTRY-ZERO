import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { Badge, Dialog } from '@/components/ui';
import { ScoringGuide } from '@/components/ScoringGuide';
import { modeLabel } from '@/features/challenges/shared';
import { useNow } from '@/hooks/useNow';
import { formatDuration } from '@/utils/format';

/**
 * Game status bar: mode, round, timer, remaining countries and points.
 * The timer counts from the server's start time, corrected by the server clock offset, so
 * changing the device clock does not change it. It is display only; the server records the time.
 */
export function Hud() {
  const { t } = useTranslation();
  const a = useGameStore((s) => s.attempt);
  const remaining = useGameStore((s) => s.active.size);
  const phase = useGameStore((s) => s.phase);
  if (!a) return null;
  const cur = a.current;
  const roundNo = phase === 'review' || !cur ? (a.history[a.history.length - 1]?.round_no ?? a.round_count) : cur.round_no;
  const pts = a.mistakes_remaining;
  const ratio = a.starting_points ? pts / a.starting_points : 1;
  const ptsTone = ratio <= 0.2 ? 'text-[var(--danger)]' : ratio <= 0.5 ? 'text-[var(--gold)]' : 'text-[var(--teal)]';
  // "Low points": a fifth of the start or less, or 3 points or fewer (whichever is reached first).
  const low = pts > 0 && (ratio <= 0.2 || pts <= 3);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-fg/10 bg-[var(--panel-solid)] px-3 py-1 sm:gap-x-5 sm:py-1.5 text-xs text-[var(--muted)] sm:px-4" data-testid="hud">
      <Badge tone="accent" className="px-2 text-[10px] uppercase sm:px-2.5 sm:text-xs">
        <span className="hidden sm:inline">{a.kind === 'continent' ? t('modes.continent') : t('hud.daily')} · </span>
        {modeLabel(t, a.mode, a.continent)}
      </Badge>
      {a.kind === 'daily' && a.puzzle_no != null && <span className="hidden sm:inline" data-testid="hud-puzzle-no">#{a.puzzle_no}</span>}
      {a.is_recovery && <Badge tone="warn">{t('game.recovery')}</Badge>}
      {a.history.length === 0 && a.status === 'in_progress' && (
        <span className="hidden rounded-full bg-[var(--primary)]/15 px-2.5 py-0.5 font-semibold text-[var(--primary)] sm:inline" data-testid="start-points">
          {t('scoring.startedWith', { count: a.starting_points })}
        </span>
      )}
      <Stat label={t('hud.round')} testId="round-label">
        {roundNo}/{a.round_count}
      </Stat>
      <div className="ms-auto flex items-center gap-3 sm:gap-4">
        <Stat label={t('hud.time')} testId="timer">
          <Timer startedAt={a.started_at} serverNow={a.server_now} finishedMs={a.completion_ms} />
        </Stat>
        <Stat label={t('game.remaining')} testId="remaining">
          {remaining}
        </Stat>
        <span className="relative flex items-center gap-1.5">
          <Stat label={t('game.pointsLeft')} testId="points" valueClass={ptsTone}>
            <Points value={pts} />
            <span className="text-xs font-bold text-[var(--muted)]">/{a.starting_points}</span>
          </Stat>
          {low && (
            <span className="rounded-full bg-[var(--danger)]/15 px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--danger)]" role="status" data-testid="low-points">
              {t('scoring.low')}
            </span>
          )}
          <ScoringHelp continent={a.kind === 'continent' ? a.continent : null} starting={a.starting_points} />
        </span>
      </div>
    </div>
  );
}

function Stat({ label, children, testId, valueClass = 'text-[var(--text)]' }: { label: string; children: React.ReactNode; testId: string; valueClass?: string }) {
  return (
    <span className="flex flex-col items-start leading-none sm:items-center">
      <span className="hidden text-[10px] font-bold uppercase tracking-wider sm:inline">{label}</span>
      <span className="sr-only sm:hidden">{label}</span>
      <strong className={`cz-num text-base sm:text-2xl ${valueClass}`} data-testid={testId}>
        {children}
      </strong>
    </span>
  );
}

function Timer({ startedAt, serverNow, finishedMs }: { startedAt: string; serverNow: string; finishedMs: number | null }) {
  const { i18n } = useTranslation();
  const [offset] = useState(() => new Date(serverNow).getTime() - Date.now());
  const now = useNow(1000) + offset;
  const ms = finishedMs ?? Math.max(0, now - new Date(startedAt).getTime());
  return <>{formatDuration(ms, i18n.language)}</>;
}

/**
 * The authoritative points value from the server, with a short "−N" cue when it drops.
 * It only animates what the server returned; it never computes points itself.
 */
export function Points({ value }: { value: number }) {
  const prev = useRef(value);
  const valueRef = useRef<HTMLSpanElement>(null);
  const [loss, setLoss] = useState<{ n: number; id: number } | null>(null);
  useEffect(() => {
    if (value < prev.current) {
      const n = prev.current - value;
      setLoss((l) => ({ n, id: (l?.id ?? 0) + 1 }));
      // The bump plays on the same element: the number is never remounted, so only one copy can ever show.
      const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!still) valueRef.current?.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 450, easing: 'ease-out' });
    }
    prev.current = value;
  }, [value]);
  useEffect(() => {
    if (!loss) return;
    const id = window.setTimeout(() => setLoss(null), 1700);
    return () => window.clearTimeout(id);
  }, [loss]);
  return (
    <span className="relative inline-block" data-testid="points-value-wrap">
      <span ref={valueRef} className="inline-block" data-testid="points-value">
        {String(value)}
      </span>
      {/* The "−N" cue is a separate overlay; a new loss gets a new key so its animation restarts. */}
      {loss && (
        <span key={`loss-${loss.id}`} className="cz-score-loss pointer-events-none absolute -top-3 start-full ms-1 text-sm text-[var(--danger)]" aria-hidden data-testid="points-loss">
          −{loss.n}
        </span>
      )}
    </span>
  );
}

function ScoringHelp({ continent, starting }: { continent: string | null; starting: number }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="grid h-6 w-6 place-items-center rounded-full bg-fg/10 font-game text-xs sm:h-7 sm:w-7 sm:text-sm font-extrabold text-[var(--text)] hover:bg-fg/20"
        aria-label={t('scoring.help')}
        title={t('scoring.help')}
        data-testid="scoring-help"
      >
        ?
      </button>
      <Dialog open={open} onOpenChange={setOpen} title={t('scoring.title')} wide testId="scoring-dialog">
        <p className="-mt-2 mb-3 text-sm font-semibold" data-testid="scoring-started">
          {t('scoring.startedWith', { count: starting })}
        </p>
        <ScoringGuide compact highlight={continent ?? undefined} />
      </Dialog>
    </>
  );
}
