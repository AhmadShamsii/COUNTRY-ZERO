/**
 * The link for a chosen amount. Polar checkout links (buy.polar.sh / polar.sh) take the amount in cents
 * for a pay-what-you-want price, so the coffees picked here are already filled in at checkout.
 * Other links just open as they are.
 */
export function checkoutUrl(base: string, usd: number | null, theme: 'light' | 'dark', userId?: string): string {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return base;
  }
  if (!/(^|\.)polar\.sh$/.test(u.hostname)) return base;
  if (usd) u.searchParams.set('amount', String(Math.round(usd * 100)));
  // Ties the order to this player, so the polar-webhook function can unlock their Supporter badge.
  if (userId) u.searchParams.set('reference_id', userId);
  u.searchParams.set('theme', theme);
  u.searchParams.set('utm_source', 'kliminate');
  u.searchParams.set('utm_medium', 'support_page');
  return u.toString();
}
