import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { Badge } from '@/components/ui';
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
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-fg/10 bg-[var(--panel-solid)] px-3 py-1.5 text-xs text-[var(--muted)] sm:px-4" data-testid="hud">
      <Badge tone="accent" className="uppercase">
        {a.kind === 'continent' ? t('modes.continent') : t('hud.daily')} · {modeLabel(t, a.mode, a.continent)}
      </Badge>
      {a.kind === 'daily' && a.slot != null && <span className="hidden sm:inline">{t('home.challengeN', { n: a.slot })}</span>}
      {a.is_recovery && <Badge tone="warn">{t('game.recovery')}</Badge>}
      <Stat label={t('hud.round')} testId="round-label">
        {roundNo}/{a.round_count}
      </Stat>
      <div className="ms-auto flex items-center gap-4">
        <Stat label={t('hud.time')} testId="timer">
          <Timer startedAt={a.started_at} serverNow={a.server_now} finishedMs={a.completion_ms} />
        </Stat>
        <Stat label={t('game.remaining')} testId="remaining">
          {remaining}
        </Stat>
        <Stat label={t('game.pointsLeft')} testId="points" valueClass={ptsTone}>
          {pts}
          <span className="text-xs font-bold text-[var(--muted)]">/{a.starting_points}</span>
        </Stat>
      </div>
    </div>
  );
}

function Stat({ label, children, testId, valueClass = 'text-[var(--text)]' }: { label: string; children: React.ReactNode; testId: string; valueClass?: string }) {
  return (
    <span className="flex flex-col items-start leading-none sm:items-center">
      <span className="hidden text-[10px] font-bold uppercase tracking-wider sm:inline">{label}</span>
      <span className="sr-only sm:hidden">{label}</span>
      <strong className={`cz-num text-lg sm:text-2xl ${valueClass}`} data-testid={testId}>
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
