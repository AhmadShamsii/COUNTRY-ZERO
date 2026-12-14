/**
 * Game status bar for the Reddit post: one compact row (mode, round, time, countries left, points, help, sound),
 * which never wraps. The website's Hud stacks labels over large numbers, which looked misaligned in the post.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { Dialog } from '@/components/ui';
import { ScoringGuide } from '@/components/ScoringGuide';
import { Points } from '@/features/game/Hud';
import { modeLabel } from '@/features/challenges/shared';
import { useNow } from '@/hooks/useNow';
import { formatDuration } from '@/utils/format';
import { Controls } from './Controls';

export function RedditHud() {
  const { t } = useTranslation();
  const a = useGameStore((s) => s.attempt);
  const remaining = useGameStore((s) => s.active.size);
  const phase = useGameStore((s) => s.phase);
  const [help, setHelp] = useState(false);
  if (!a) return null;
  const cur = a.current;
  const roundNo = phase === 'review' || !cur ? (a.history[a.history.length - 1]?.round_no ?? a.round_count) : cur.round_no;
  const pts = a.mistakes_remaining;
  const ratio = a.starting_points ? pts / a.starting_points : 1;
  const tone = ratio <= 0.2 ? 'text-[var(--danger)]' : ratio <= 0.5 ? 'text-[var(--gold)]' : 'text-[var(--teal)]';
  return (
    <div className="flex h-10 flex-nowrap items-center gap-2.5 whitespace-nowrap border-b border-fg/10 bg-[var(--panel-solid)] px-2.5 text-xs leading-none text-[var(--muted)]" data-testid="hud">
      <span className="shrink-0 rounded-full bg-[var(--primary)]/15 px-2 py-1 text-[10px] font-bold uppercase leading-none text-[var(--primary)]">{modeLabel(t, a.mode, a.continent)}</span>
      <Item label={t('hud.round')} testId="round-label">
        {roundNo}/{a.round_count}
      </Item>
      <span className="ms-auto" />
      <Item label={t('hud.time')} testId="timer">
        <Timer startedAt={a.started_at} serverNow={a.server_now} finishedMs={a.completion_ms} />
      </Item>
      <Item label={t('game.remaining')} testId="remaining">
        {remaining}
      </Item>
      <Item label={t('game.pointsLeft')} testId="points" valueClass={tone}>
        <Points value={pts} />
        <span className="text-[10px] text-[var(--muted)]">/{a.starting_points}</span>
      </Item>
      <button type="button" onClick={() => setHelp(true)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-fg/10 text-xs font-extrabold text-[var(--text)] hover:bg-fg/20" aria-label={t('scoring.help')} title={t('scoring.help')} data-testid="scoring-help">
        ?
      </button>
      <Controls />
      <Dialog open={help} onOpenChange={setHelp} title={t('scoring.title')} wide testId="scoring-dialog">
        <p className="-mt-2 mb-3 text-sm font-semibold">{t('scoring.startedWith', { count: a.starting_points })}</p>
        <ScoringGuide compact highlight={a.kind === 'continent' ? (a.continent ?? undefined) : undefined} />
      </Dialog>
    </div>
  );
}

function Item({ label, children, testId, valueClass = 'text-[var(--text)]' }: { label: string; children: React.ReactNode; testId: string; valueClass?: string }) {
  return (
    <span className="flex shrink-0 items-baseline gap-1" title={label}>
      <span className="sr-only">{label}</span>
      <strong className={`cz-num text-sm ${valueClass}`} data-testid={testId}>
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
