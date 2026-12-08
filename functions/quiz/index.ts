import { fetchQuizzes, html, quizIndexPage } from '../../pages-lib/quiz';
import { SUPABASE_KEY, SUPABASE_URL, type Env } from '../../pages-lib/share';

/** /quiz: every published clue as a "which countries ...?" answer page. */
export const onRequestGet = async (ctx: { request: Request; env: Env }) => {
  const all = await fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY);
  if (!all?.length) return ctx.env.ASSETS.fetch(new URL('/', ctx.request.url).toString());
  return html(quizIndexPage(all));
};
