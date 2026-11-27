/**
 * The visitor's country as Cloudflare sees it (ISO 3166-1 alpha-2), used once to pre-fill the profile country.
 * Nothing is stored here; the app sends the code to set_my_country only if the player has no country yet.
 */
export const onRequestGet = async (ctx: { request: Request & { cf?: { country?: string } } }) => {
  const c = ctx.request.cf?.country ?? ctx.request.headers.get('cf-ipcountry');
  const country = c && /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1' ? c : null;
  return new Response(JSON.stringify({ country }), { headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } });
};
