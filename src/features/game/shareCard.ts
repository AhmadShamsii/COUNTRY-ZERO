import type { AttemptView } from '@/services/api';

/** Emoji strip summarising each round without revealing any answer. */
export function roundStrip(a: AttemptView): string {
  return a.history.map((h) => (h.points_lost === 0 ? '🟩' : h.points_lost <= 3 ? '🟨' : '🟥')).join('');
}

export function shareText(a: AttemptView, t: (k: string, o?: Record<string, unknown>) => string, url: string | null, mode: string): string {
  const result = a.status === 'won' ? t('results.won') : t('results.lost');
  const head =
    a.kind === 'daily'
      ? t('results.shareText', { date: a.schedule_date, slot: a.slot, result, score: a.score ?? 0, max: a.starting_points })
      : t('results.shareTextContinent', { mode, result, score: a.score ?? 0, max: a.starting_points });
  return [head, roundStrip(a), url].filter(Boolean).join('\n');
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
  g.fillText('Country Zero', 70, 100);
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
