import { fetchQuizzes, html, quizPage } from '../../pages-lib/quiz';
import { SUPABASE_KEY, SUPABASE_URL, type Env } from '../../pages-lib/share';

/** /quiz/<slug>: one clue's answer page. Unknown slugs go to the quiz index (301), so old links keep working. */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { slug: string } }) => {
  const slug = String(ctx.params.slug ?? '').toLowerCase();
  const all = await fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY);
  if (!all) return ctx.env.ASSETS.fetch(new URL('/', ctx.request.url).toString());
  const q = all.find((x) => x.slug === slug);
  if (!q) return new Response(null, { status: 301, headers: { location: '/quiz', 'cache-control': 'public, max-age=600' } });
  return html(quizPage(q, all));
};
