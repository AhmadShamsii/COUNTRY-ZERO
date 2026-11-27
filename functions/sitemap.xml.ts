import { sitemap, todayUtc } from '../pages-lib/seo';

/** Generated so the archive dates stay current. */
export const onRequestGet = () =>
  new Response(sitemap(todayUtc()), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
