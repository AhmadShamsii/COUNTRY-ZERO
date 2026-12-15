/**
 * Polar checkout links for the Kliminate Supporter Pack (one-time, pay what you want) and the monthly version.
 * Set these in the Cloudflare Pages build settings. While VITE_SUPPORT_URL is empty the support page
 * shows "Coming soon" instead of the payment button.
 */
const env = (k: string) => ((import.meta.env[k] as string | undefined) ?? '').trim();
export const SUPPORT_URL = env('VITE_SUPPORT_URL');
/** Optional separate link for monthly support (for example a membership page); falls back to SUPPORT_URL. */
export const SUPPORT_MONTHLY_URL = env('VITE_SUPPORT_MONTHLY_URL') || SUPPORT_URL;
/** Monthly Supporter price in US dollars, as set on the Polar product. */
export const MONTHLY_PRICE = Number(env('VITE_SUPPORT_MONTHLY_PRICE')) || 5;

