import type { ReactNode } from 'react';
import { Controls } from './Controls';
import type { PuzzleMeta } from '../../shared/game';

export const PLACE: Record<string, string> = { europe: 'Europe', africa: 'Africa', asia: 'Asia', americas_oceania: 'Americas & Oceania' };
export const placeLabel = (p: Pick<PuzzleMeta, 'mode' | 'continent' | 'mystery'>) =>
  p.mode === 'world' ? 'World' : p.mystery ? 'Mystery continent' : (PLACE[p.continent ?? ''] ?? 'Continent');
export const placeEmoji = (p: Pick<PuzzleMeta, 'mode' | 'continent' | 'mystery'>) =>
  p.mode === 'world' ? '🌐' : p.mystery ? '❓' : p.continent === 'asia' ? '🌏' : p.continent === 'americas_oceania' ? '🌎' : '🌍';

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="28" fill="#0c1726" stroke="#e8d9b5" strokeWidth="4" />
      <path d="M24 19v26M42 19L25 32l17 13" fill="none" stroke="#ff6a3d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Header({ p, right }: { p: PuzzleMeta; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <Logo />
      <div className="min-w-0 flex-1">
        <div className="font-display text-lg leading-none tracking-wide text-[var(--text)]">KLIMINATE</div>
        <div className="mt-1 text-xs font-semibold text-[var(--muted)]">
          Puzzle #{p.no} · {placeEmoji(p)} {placeLabel(p)}
        </div>
      </div>
      {right ?? <Controls />}
    </div>
  );
}

/** Time until the next daily post (13:00 UTC). */
export function untilNextPuzzle(now = Date.now()): string {
  const d = new Date(now);
  let next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 13, 0, 0);
  if (next <= now) next += 86_400_000;
  const mins = Math.round((next - now) / 60_000);
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
}
