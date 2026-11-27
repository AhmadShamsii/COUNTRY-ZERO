import { archivePage, todayUtc } from '../../pages-lib/seo';
import { renderPage } from '../../pages-lib/render';
import type { Env } from '../../pages-lib/share';

/** /archive/<date>: crawlable text for that day's puzzle; the SPA takes over on load. */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { date: string } }) => {
  const page = archivePage(String(ctx.params.date ?? ''), todayUtc());
  return page ? renderPage(ctx.env, ctx.request, page) : ctx.env.ASSETS.fetch(new URL('/', ctx.request.url).toString());
};
