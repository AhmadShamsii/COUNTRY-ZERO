/** Same rounding as the server (largest remainder), so the preview matches the batch targets. */
export function splitByWeights(count: number, weights: Record<string, number>): Record<string, number> {
  const entries = Object.entries(weights).map(([k, v]) => [k, Math.max(0, Number(v) || 0)] as const);
  const total = entries.reduce((n, [, v]) => n + v, 0);
  if (total <= 0) return {};
  const raw = entries.map(([k, v]) => ({ k, raw: (count * v) / total }));
  const out: Record<string, number> = Object.fromEntries(raw.map((r) => [r.k, Math.floor(r.raw)]));
  let left = count - Object.values(out).reduce((n, v) => n + v, 0);
  const order = [...raw].sort((a, b) => b.raw - Math.floor(b.raw) - (a.raw - Math.floor(a.raw)) || (a.k < b.k ? -1 : 1));
  for (const r of order) {
    if (left <= 0) break;
    out[r.k] += 1;
    left -= 1;
  }
  return out;
}
