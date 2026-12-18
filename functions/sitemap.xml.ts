import { isoDate, sitemap, todayUtc } from '../pages-lib/seo';
import { fetchPublishedDates, SUPABASE_KEY, SUPABASE_URL, type Env } from '../pages-lib/share';
import { buildCountries, fetchQuizzes, indexableHub } from '../pages-lib/quiz';
import { LANDING_PATHS } from '../pages-lib/landing';
import { LETTER_PATHS } from '../pages-lib/letters';
import { EVENT_PATHS } from '../pages-lib/events';
import { SEASONAL_PATHS } from '../pages-lib/seasonal';
import { LISTS } from '../pages-lib/lists';
import { fetchAnswerDays } from '../pages-lib/answers';

/** Generated so the archive lists only published, still-playable days. */
export const onRequestGet = async (ctx: { env: Env }) => {
  const today = todayUtc();
  const [published, quizzes, answers] = await Promise.all([
    fetchPublishedDates(ctx.env, isoDate(Date.parse(today) - 7 * 86_400_000), today),
    fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY),
    fetchAnswerDays(ctx.env, today),
  ]);
  const answerPaths = answers.length ? ['/answers', ...answers.map(([d]) => `/answers/${d}`)] : [];
  return new Response(sitemap(today, published, quizzes?.map((q) => q.slug) ?? [], quizzes ? buildCountries(quizzes).filter(indexableHub).map((c) => c.slug) : [], [...LANDING_PATHS, ...SEASONAL_PATHS, ...LETTER_PATHS, ...EVENT_PATHS, '/press', '/list', ...LISTS.map((l) => `/list/${l.slug}`), ...answerPaths]), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
