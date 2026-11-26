import { fetchShare, previewDescription, previewTitle, type Env } from '../../pages-lib/share';

/**
 * /c/<share id>: the SPA page, with Open Graph and Twitter tags for this result, so WhatsApp,
 * iMessage, Discord and X show "Can you beat 87/100 on Kliminate #42?" and the score card.
 */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { id: string } }) => {
  const url = new URL(ctx.request.url);
  const id = String(ctx.params.id ?? '');
  const [page, share] = await Promise.all([ctx.env.ASSETS.fetch(new URL('/', url).toString()), fetchShare(ctx.env, id)]);
  if (!share) return page;
  const title = previewTitle(share);
  const desc = previewDescription(share);
  const image = `${url.origin}/og/${encodeURIComponent(id)}.png`;
  const canonical = `${url.origin}/c/${encodeURIComponent(id)}`;
  const set = (value: string) => ({ element: (el: Element) => el.setAttribute('content', value) });
  const res = new HTMLRewriter()
    .on('title', { element: (el: Element) => el.setInnerContent(`${title} | Kliminate`) })
    .on('meta[name="description"]', set(desc))
    .on('link[rel="canonical"]', { element: (el: Element) => el.setAttribute('href', canonical) })
    .on('meta[property="og:url"]', set(canonical))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:description"]', set(desc))
    .on('meta[property="og:image"]', set(image))
    .on('meta[property="og:image:alt"]', set(title))
    .on('meta[name="twitter:title"]', set(title))
    .on('meta[name="twitter:description"]', set(desc))
    .on('meta[name="twitter:image"]', set(image))
    .transform(page);
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'public, max-age=300');
  return new Response(res.body, { status: 200, headers });
};
