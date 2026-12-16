import { answerPage, fetchAnswer, fetchAnswerDays } from '../../pages-lib/answers';
import { html } from '../../pages-lib/quiz';
import { todayUtc } from '../../pages-lib/seo';
import type { Env } from '../../pages-lib/share';

/** /answers/<date>: a finished daily puzzle's hidden country and clues. Not finished yet or unknown: the index. */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { date: string } }) => {
  const date = String(ctx.params.date ?? '');
  const today = todayUtc();
  const [a, recent] = await Promise.all([fetchAnswer(ctx.env, date), fetchAnswerDays(ctx.env, today, 30)]);
  if (!a) return new Response(null, { status: 302, headers: { location: '/answers', 'cache-control': 'public, max-age=300' } });
  return html(answerPage(a, today, recent));
};
