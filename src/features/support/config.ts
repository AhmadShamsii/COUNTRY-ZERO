/**
 * Polar checkout links for the Kliminate Supporter Pack (one-time, pay what you want) and the monthly version.
 * Set these in the Cloudflare Pages build settings.
 */
const env = (k: string) => ((import.meta.env[k] as string | undefined) ?? '').trim();
// Defaults: Kliminate's Polar checkout links (Ahmad 2026-12-15). An env var overrides them.
export const SUPPORT_URL = env('VITE_SUPPORT_URL') || 'https://buy.polar.sh/polar_cl_CKDWKjsr5M2o9uMZhlBUTX6C99cU5o37kWIti2XZUAW';
/** Optional separate link for monthly support (for example a membership page); falls back to SUPPORT_URL. */
export const SUPPORT_MONTHLY_URL = env('VITE_SUPPORT_MONTHLY_URL') || 'https://buy.polar.sh/polar_cl_6bET7WnwqVl2uv3RKlQQqDF4f92heJ3gsZKVw1siYsW';
/** Monthly Supporter price in US dollars, as set on the Polar product. */
export const MONTHLY_PRICE = Number(env('VITE_SUPPORT_MONTHLY_PRICE')) || 5;

