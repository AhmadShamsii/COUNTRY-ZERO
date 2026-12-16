import { isoDate, sitemap, todayUtc } from '../pages-lib/seo';
import { fetchPublishedDates, SUPABASE_KEY, SUPABASE_URL, type Env } from '../pages-lib/share';
import { buildCountries, fetchQuizzes, indexableHub } from '../pages-lib/quiz';
import { LANDING_PATHS } from '../pages-lib/landing';
import { SEASONAL_PATHS } from '../pages-lib/seasonal';
import { LISTS } from '../pages-lib/lists';

/** Generated so the archive lists only published, still-playable days. */
export const onRequestGet = async (ctx: { env: Env }) => {
  const today = todayUtc();
  const [published, quizzes] = await Promise.all([
    fetchPublishedDates(ctx.env, isoDate(Date.parse(today) - 7 * 86_400_000), today),
    fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY),
  ]);
  return new Response(sitemap(today, published, quizzes?.map((q) => q.slug) ?? [], quizzes ? buildCountries(quizzes).filter(indexableHub).map((c) => c.slug) : [], [...LANDING_PATHS, ...SEASONAL_PATHS, '/list', ...LISTS.map((l) => `/list/${l.slug}`)]), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
