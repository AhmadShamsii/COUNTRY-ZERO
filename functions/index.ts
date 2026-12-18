import { homePage } from '../pages-lib/seo';
import { renderPage } from '../pages-lib/render';
import type { Env } from '../pages-lib/share';

/** "/" with real text in #root for crawlers; the SPA takes over on load. */
export const onRequestGet = (ctx: { request: Request; env: Env }) => renderPage(ctx.env, ctx.request, homePage());
