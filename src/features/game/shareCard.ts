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

/** The result line: survived with the score, or how far a lost game got (Ahmad 2026-12-16: brag on a win, worth sharing on a loss). */
export function outcomeLine(a: AttemptView): string {
  const rounds = a.history.length;
  if (a.status === 'won') {
    const flawless = a.history.every((h) => h.points_lost === 0);
    return `${flawless ? '🏆 Flawless! Survived all' : '🛡️ Survived all'} ${a.round_count} rounds · ${a.score ?? 0}/${a.starting_points}`;
  }
  if (a.end_reason === 'wrong_final_country') return '😬 So close! Wrong country left in the final round';
  if (rounds >= a.round_count) return '😬 So close! Out in the final round';
  return `💀 Knocked out in round ${Math.max(1, rounds)} of ${a.round_count}`;
}

/** The dare under the result: what makes a friend tap the link. */
export function dareLine(a: AttemptView): string {
  return a.status === 'won' ? 'Can you beat my score? 👇' : 'Can you survive it? 👇';
}

/** "Still further than 40% of players" on a loss (only when the server knows the percentage). */
export function lossConsolation(a: AttemptView, info: ShareInfo | null): string | null {
  return a.status === 'lost' && info?.beat_pct != null && info.beat_pct > 0 ? `Still got further than ${info.beat_pct}% of players` : null;
}

/**
 * Kliminate #21 🌍 Africa
 * 🟩🟩🟨🟩🟥🟩
 * 🛡️ Survived all 6 rounds · 21/25 · 🔥3
 * Can you beat my score? 👇
 * https://kliminate.com/c/<id>?ref=share
 * Never names the hidden country.
 */
export function shareText(a: AttemptView, info: ShareInfo | null, mode: string): string {
  const no = info?.puzzle_no ?? a.puzzle_no;
  const head = a.kind === 'daily' ? `Kliminate${no ? ` #${no}` : ''} ${placeEmoji(a.mode, a.continent)} ${mode}` : `Kliminate ${placeEmoji(a.mode, a.continent)} ${mode}`;
  const streak = info && info.streak > 0 ? ` · 🔥${info.streak}` : '';
  const brag = rareRound(a, info?.round_pct);
  const extra = brag ? `Aced round ${brag.round} (only ${brag.pct}% did)` : lossConsolation(a, info);
  return [head, roundStrip(a), `${outcomeLine(a)}${streak}`, ...(extra ? [extra] : []), dareLine(a), info ? shareUrl(info.share_id) : shareOrigin()].join('\n');
}

export interface PictureOpts {
  /** "Daily #24 · Europe" */
  label: string;
  /** Big line: "Survived all 6 rounds" / "Knocked out in round 3" */
  headline: string;
  /** Under the headline: "Better than 82% of players" */
  sub: string | null;
  won: boolean;
  score: number;
  max: number;
  streak: number;
  /** Points lost per round (as in the emoji strip) and the round count. */
  pointsLost: number[];
  roundCount: number;
  /** "Can you beat me?" */
  dare: string;
  /** Text of the site address at the bottom. */
  site: string;
  /** Labels for "score" and "day streak" in the player's language. */
  scoreLabel: string;
  streakLabel: string;
  /** Shown on a loss instead of the score (always 0): "3/7 rounds". */
  roundsLabel: string;
}

const PIC = { bg1: '#0b1724', bg2: '#12243a', text: '#f4ecda', muted: '#a3b3c5', primary: '#2fd1a6', gold: '#f6c445', danger: '#ff5c7c', amber: '#f6a945', grey: '#2a3a50', logoRing: '#e8d9b5', logoK: '#ff6a3d' };

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Splits text into lines that fit the width (at most `max` lines). */
function wrap(g: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, max);
}

/**
 * The share picture: 1080×1350 (4:5, the shape Instagram and WhatsApp status show best), in the game's dark theme
 * with the logo. Never shows the hidden country.
 */
export async function renderSharePicture(o: PictureOpts): Promise<Blob | null> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  try {
    await Promise.all(['400 60px Bungee', '900 60px "Nunito Variable"', '700 40px "DM Sans Variable"'].map((f) => document.fonts?.load(f)));
  } catch {
    /* fall back to system fonts */
  }
  const display = 'Bungee, "Nunito Variable", system-ui, sans-serif';
  const game = '"Nunito Variable", Nunito, system-ui, sans-serif';
  const sans = '"DM Sans Variable", "DM Sans", system-ui, sans-serif';

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, PIC.bg2);
  bg.addColorStop(1, PIC.bg1);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // Soft glow behind the headline: gold on a win, teal on a loss.
  const glow = g.createRadialGradient(W / 2, 430, 40, W / 2, 430, 620);
  glow.addColorStop(0, o.won ? 'rgba(246,196,69,0.32)' : 'rgba(47,209,166,0.18)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
  // Faint dotted globe grid.
  g.fillStyle = 'rgba(244,236,218,0.05)';
  for (let y = 40; y < H; y += 54) for (let x = 40; x < W; x += 54) g.fillRect(x, y, 4, 4);

  // Logo: the K mark and the word mark.
  g.save();
  g.translate(W / 2 - 230, 70);
  g.fillStyle = '#0c1726';
  g.strokeStyle = PIC.logoRing;
  g.lineWidth = 6;
  g.beginPath();
  g.arc(42, 42, 38, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.strokeStyle = PIC.logoK;
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(31, 25);
  g.lineTo(31, 60);
  g.moveTo(56, 25);
  g.lineTo(33, 42);
  g.lineTo(56, 60);
  g.stroke();
  g.restore();
  g.textBaseline = 'middle';
  g.font = `400 64px ${display}`;
  const kli = 'Kli';
  g.fillStyle = PIC.text;
  g.textAlign = 'left';
  const kx = W / 2 - 130;
  g.fillText(kli, kx, 114);
  g.fillStyle = PIC.primary;
  g.fillText('minate', kx + g.measureText(kli).width, 114);

  g.textAlign = 'center';
  g.fillStyle = PIC.muted;
  g.font = `700 40px ${sans}`;
  g.fillText(o.label, W / 2, 210);

  // Headline.
  g.fillStyle = o.won ? PIC.gold : PIC.text;
  g.font = `900 92px ${game}`;
  const lines = wrap(g, o.headline, W - 140, 3);
  const top = lines.length > 2 ? 330 : 370;
  lines.forEach((l, i) => g.fillText(l, W / 2, top + i * 100));
  let y = top + lines.length * 100 + 10;
  if (o.sub) {
    g.fillStyle = PIC.primary;
    g.font = `800 46px ${game}`;
    g.fillText(o.sub, W / 2, y);
  }
  y += 110;

  // Round squares.
  const n = Math.max(o.roundCount, o.pointsLost.length);
  const size = Math.min(104, Math.floor((W - 160 - (n - 1) * 16) / n));
  const total = n * size + (n - 1) * 16;
  for (let i = 0; i < n; i++) {
    const x = (W - total) / 2 + i * (size + 16);
    const p = o.pointsLost[i];
    const lostHere = !o.won && i === o.pointsLost.length - 1;
    g.fillStyle = i >= o.pointsLost.length ? PIC.grey : lostHere || p > 3 ? PIC.danger : p > 0 ? PIC.amber : PIC.primary;
    roundRect(g, x, y, size, size, 18);
    g.fill();
  }
  y += size + 70;

  // Score and streak tiles.
  const tiles: [string, string][] = [o.won ? [`${o.score}/${o.max}`, o.scoreLabel] : [`${o.pointsLost.length}/${o.roundCount}`, o.roundsLabel]];
  if (o.streak > 0) tiles.push([`🔥 ${o.streak}`, o.streakLabel]);
  const tw = 380;
  const gap = 40;
  const tx0 = (W - (tiles.length * tw + (tiles.length - 1) * gap)) / 2;
  tiles.forEach(([v, k], i) => {
    const x = tx0 + i * (tw + gap);
    g.fillStyle = 'rgba(244,236,218,0.07)';
    roundRect(g, x, y, tw, 176, 32);
    g.fill();
    g.fillStyle = PIC.text;
    g.font = `900 84px ${game}`;
    g.fillText(v, x + tw / 2, y + 74);
    g.fillStyle = PIC.muted;
    g.font = `700 34px ${sans}`;
    g.fillText(k, x + tw / 2, y + 140);
  });

  // Dare and site.
  g.fillStyle = PIC.text;
  g.font = `900 64px ${game}`;
  g.fillText(o.dare, W / 2, H - 215);
  g.fillStyle = PIC.primary;
  roundRect(g, W / 2 - 270, H - 160, 540, 100, 50);
  g.fill();
  g.fillStyle = '#062019';
  g.font = `800 48px ${game}`;
  g.fillText(o.site, W / 2, H - 110);

  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}
