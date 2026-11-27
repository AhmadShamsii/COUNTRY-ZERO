import { dailyPage, renderPage, todayUtc } from '../pages-lib/seo';
import type { Env } from '../pages-lib/share';

export const onRequestGet = (ctx: { request: Request; env: Env }) => renderPage(ctx.env, ctx.request, dailyPage(todayUtc()));
