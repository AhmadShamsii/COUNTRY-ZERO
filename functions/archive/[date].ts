import { archivePage, todayUtc } from '../../pages-lib/seo';
import { renderPage } from '../../pages-lib/render';
import { fetchPublishedDates, type Env } from '../../pages-lib/share';

/** /archive/<date>: crawlable text for a published day's puzzle; the SPA takes over on load. */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { date: string } }) => {
  const date = String(ctx.params.date ?? '');
  const published = /^\d{4}-\d{2}-\d{2}$/.test(date) ? await fetchPublishedDates(ctx.env, date, date) : null;
  const page = archivePage(date, todayUtc(), published);
  return page ? renderPage(ctx.env, ctx.request, page) : ctx.env.ASSETS.fetch(new URL('/', ctx.request.url).toString());
};
