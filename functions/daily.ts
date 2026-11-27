import { dailyPage, isoDate, todayUtc } from '../pages-lib/seo';
import { renderPage } from '../pages-lib/render';
import { fetchPublishedDates, type Env } from '../pages-lib/share';

export const onRequestGet = async (ctx: { request: Request; env: Env }) => {
  const today = todayUtc();
  const published = await fetchPublishedDates(ctx.env, isoDate(Date.parse(today) - 7 * 86_400_000), today);
  return renderPage(ctx.env, ctx.request, dailyPage(today, published));
};
