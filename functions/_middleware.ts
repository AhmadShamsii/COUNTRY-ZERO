/**
 * One domain for shares and SEO: the old pages.dev address and www answer with a 301 to
 * https://kliminate.com (same path and query). Preview deployments (<hash>.country-zero.pages.dev)
 * are left alone. Static files are excluded in public/_routes.json, so this runs once per page.
 */
const OLD_HOSTS = new Set(['country-zero.pages.dev', 'www.kliminate.com']);

export const onRequest = async (ctx: { request: Request; next: () => Promise<Response> }) => {
  const url = new URL(ctx.request.url);
  if (OLD_HOSTS.has(url.hostname) || (url.protocol === 'http:' && url.hostname === 'kliminate.com')) {
    return new Response(null, { status: 301, headers: { location: `https://kliminate.com${url.pathname}${url.search}`, 'cache-control': 'public, max-age=86400' } });
  }
  const res = await ctx.next();
  // Preview deployments (<hash>.country-zero.pages.dev) must never compete with kliminate.com in search.
  if (url.hostname.endsWith('.country-zero.pages.dev')) {
    const out = new Response(res.body, res);
    out.headers.set('x-robots-tag', 'noindex, nofollow');
    return out;
  }
  return res;
};
