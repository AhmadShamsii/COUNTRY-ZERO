/** Worker-only half of the SEO pages (uses HTMLRewriter, so it stays out of the app's type check). */
import type { Page } from './seo';
import type { Env } from './share';

/** Serves the SPA shell with this page's tags and content. */
export async function renderPage(env: Env, request: Request, page: Page): Promise<Response> {
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new URL('/', url).toString());
  const canonical = `https://kliminate.com${page.path}`;
  const set = (value: string) => ({ element: (el: Element) => el.setAttribute('content', value) });
  const res = new HTMLRewriter()
    .on('title', { element: (el: Element) => el.setInnerContent(page.title) })
    .on('meta[name="description"]', set(page.description))
    .on('link[rel="canonical"]', { element: (el: Element) => el.setAttribute('href', canonical) })
    .on('meta[property="og:url"]', set(canonical))
    .on('meta[property="og:title"]', set(page.title))
    .on('meta[property="og:description"]', set(page.description))
    .on('meta[name="twitter:title"]', set(page.title))
    .on('meta[name="twitter:description"]', set(page.description))
    .on('#root', { element: (el: Element) => el.setInnerContent(page.body, { html: true }) })
    .transform(shell);
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'public, max-age=600');
  return new Response(res.body, { status: 200, headers });
}
