/**
 * The link for a chosen amount. Polar checkout links (buy.polar.sh / polar.sh) take the amount in cents
 * for a pay-what-you-want price, so the coffees picked here are already filled in at checkout.
 * Other tip pages just open as they are.
 */
export function checkoutUrl(base: string, usd: number, theme: 'light' | 'dark'): string {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return base;
  }
  if (!/(^|\.)polar\.sh$/.test(u.hostname)) return base;
  u.searchParams.set('amount', String(Math.round(usd * 100)));
  u.searchParams.set('theme', theme);
  u.searchParams.set('utm_source', 'kliminate');
  u.searchParams.set('utm_medium', 'support_page');
  return u.toString();
}
