import type { AttemptView } from '@/services/api';

/** One square per round: 🟩 no points lost, 🟨 1–3, 🟥 more (or the round that ended a lost game), ⬛ not reached. */
export function squares(pointsLost: number[], roundCount: number, lost: boolean): string {
  const total = Math.max(roundCount, pointsLost.length);
  return Array.from({ length: total }, (_, i) => {
    if (i >= pointsLost.length) return '⬛';
    const p = pointsLost[i];
    if (lost && i === pointsLost.length - 1) return '🟥';
    return p === 0 ? '🟩' : p <= 3 ? '🟨' : '🟥';
  }).join('');
}

/** Emoji strip summarising each round without revealing any answer. */
export function roundStrip(a: AttemptView): string {
  return squares(
    a.history.map((h) => h.points_lost),
    a.round_count,
    a.status === 'lost',
  );
}

/** Canonical site for share links: kliminate.com in production, the local origin in development. */
export function shareOrigin(): string {
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' ? window.location.origin : 'https://kliminate.com';
}

export interface ShareInfo {
  share_id: string;
  puzzle_no: number | null;
  last_slot: number;
  streak: number;
  beat_pct?: number | null;
  round_pct?: Record<string, number> | null;
}

/** The hardest round the player got without losing a point, if at most 25% of players did. */
export function rareRound(a: AttemptView, pct: Record<string, number> | null | undefined): { round: number; pct: number } | null {
  if (!pct) return null;
  let best: { round: number; pct: number } | null = null;
  for (const h of a.history) {
    const p = pct[String(h.round_no)];
    if (h.points_lost === 0 && p != null && p <= 25 && (!best || p < best.pct)) best = { round: h.round_no, pct: p };
  }
  return best;
}

export const shareUrl = (shareId: string) => `${shareOrigin()}/c/${shareId}?ref=share`;

/** Globe emoji for a place: 🌍 Europe and Africa, 🌏 Asia, 🌎 the Americas & Oceania, 🌐 World. */
export function placeEmoji(mode: string, continent: string | null): string {
  if (mode === 'world') return '🌐';
  return continent === 'asia' ? '🌏' : continent === 'americas_oceania' ? '🌎' : '🌍';
}

/** The result line: survived with the score, or why the game was lost. */
export function outcomeLine(a: AttemptView): string {
  if (a.status === 'won') return `🛡️ Hidden country survived · ${a.score ?? 0}/${a.starting_points}`;
  if (a.end_reason === 'wrong_final_country') return '❌ Wrong country left in the final round';
  return `💀 Out of points in round ${Math.max(1, a.history.length)}`;
}

/**
 * Kliminate #21 🌍 Africa
 * 🟩🟩🟨🟩🟥🟩
 * 🛡️ Hidden country survived · 21/25 · 🔥3
 * https://kliminate.com/c/<id>?ref=share
 * Never names the hidden country.
 */
export function shareText(a: AttemptView, info: ShareInfo | null, mode: string): string {
  const no = info?.puzzle_no ?? a.puzzle_no;
  const head = a.kind === 'daily' ? `Kliminate${no ? ` #${no}` : ''} ${placeEmoji(a.mode, a.continent)} ${mode}` : `Kliminate ${placeEmoji(a.mode, a.continent)} ${mode}`;
  const streak = info && info.streak > 0 ? ` · 🔥${info.streak}` : '';
  const brag = rareRound(a, info?.round_pct);
  return [head, roundStrip(a), `${outcomeLine(a)}${streak}`, ...(brag ? [`Aced round ${brag.round} (only ${brag.pct}% did)`] : []), info ? shareUrl(info.share_id) : shareOrigin()].join('\n');
}

/** Renders a 1200×630 PNG result card on a canvas. Contains no hidden-country information on a loss. */
export async function renderCard(opts: { title: string; subtitle: string; score: number; max: number; band: string; lines: string[]; strip: string }): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 630;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, 1200, 630);
  grad.addColorStop(0, '#14263f');
  grad.addColorStop(1, '#2a1612');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1200, 630);
  g.fillStyle = '#ff6a3d';
  g.beginPath();
  g.arc(1080, 110, 180, 0, Math.PI * 2);
  g.globalAlpha = 0.18;
  g.fill();
  g.globalAlpha = 1;
  g.fillStyle = '#f3ead6';
  g.font = '800 44px system-ui, sans-serif';
  g.fillText('Kliminate', 70, 100);
  g.fillStyle = '#9aa7bd';
  g.font = '500 28px system-ui, sans-serif';
  g.fillText(opts.subtitle, 70, 145);
  g.fillStyle = '#f3ead6';
  g.font = '800 64px system-ui, sans-serif';
  g.fillText(opts.title, 70, 250);
  g.fillStyle = '#ff6a3d';
  g.font = '900 150px system-ui, sans-serif';
  g.fillText(String(opts.score), 70, 420);
  const scoreWidth = g.measureText(String(opts.score)).width;
  g.fillStyle = '#9aa7bd';
  g.font = '600 34px system-ui, sans-serif';
  g.fillText(`/${opts.max} · ${opts.band}`, 90 + scoreWidth, 420);
  g.font = '500 26px system-ui, sans-serif';
  opts.lines.forEach((l, i) => g.fillText(l, 70, 480 + i * 36));
  g.font = '40px system-ui, sans-serif';
  g.fillText(opts.strip, 70, 590);
  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}
