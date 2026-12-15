/**
 * Where "Support the team" sends players: a Buy Me a Coffee, Ko-fi or Patreon page.
 * Set these in the Cloudflare Pages build settings. While VITE_SUPPORT_URL is empty the support page
 * shows "Coming soon" instead of the payment button.
 */
const env = (k: string) => ((import.meta.env[k] as string | undefined) ?? '').trim();
export const SUPPORT_URL = env('VITE_SUPPORT_URL');
/** Optional separate link for monthly support (for example a membership page); falls back to SUPPORT_URL. */
export const SUPPORT_MONTHLY_URL = env('VITE_SUPPORT_MONTHLY_URL') || SUPPORT_URL;
/** Price of one coffee in US dollars, as set on the tip page (Buy Me a Coffee's default is 5). */
export const COFFEE_PRICE = Number(env('VITE_SUPPORT_PRICE')) || 5;

