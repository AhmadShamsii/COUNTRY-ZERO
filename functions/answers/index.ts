import { answersIndexPage, fetchAnswerDays } from '../../pages-lib/answers';
import { html } from '../../pages-lib/quiz';
import { todayUtc } from '../../pages-lib/seo';
import type { Env } from '../../pages-lib/share';

/** /answers: every finished daily puzzle of the last 60 days, newest first. */
export const onRequestGet = async (ctx: { env: Env }) => html(answersIndexPage(await fetchAnswerDays(ctx.env, todayUtc())));
