import { isoDate, sitemap, todayUtc } from '../pages-lib/seo';
import { fetchPublishedDates, type Env } from '../pages-lib/share';

/** Generated so the archive lists only published, still-playable days. */
export const onRequestGet = async (ctx: { env: Env }) => {
  const today = todayUtc();
  const published = await fetchPublishedDates(ctx.env, isoDate(Date.parse(today) - 7 * 86_400_000), today);
  return new Response(sitemap(today, published), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
