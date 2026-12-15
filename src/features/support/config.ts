/**
 * Where "Support the team" sends players: a Buy Me a Coffee, Ko-fi or Patreon page.
 * Set VITE_SUPPORT_URL in the Cloudflare Pages build settings (or change the fallback here).
 * While it is empty the support page shows "coming soon" instead of payment buttons.
 */
export const SUPPORT_URL: string = ((import.meta.env.VITE_SUPPORT_URL as string | undefined) ?? '').trim();
