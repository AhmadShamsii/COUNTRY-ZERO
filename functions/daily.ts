import { dailyPage, todayUtc } from '../pages-lib/seo';
import { renderPage } from '../pages-lib/render';
import type { Env } from '../pages-lib/share';

export const onRequestGet = (ctx: { request: Request; env: Env }) => renderPage(ctx.env, ctx.request, dailyPage(todayUtc()));
