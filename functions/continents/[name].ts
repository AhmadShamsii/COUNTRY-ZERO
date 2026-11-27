import { continentPage, renderPage } from '../../pages-lib/seo';
import type { Env } from '../../pages-lib/share';

export const onRequestGet = async (ctx: { request: Request; env: Env; params: { name: string } }) => {
  const page = continentPage(String(ctx.params.name ?? ''));
  return page ? renderPage(ctx.env, ctx.request, page) : ctx.env.ASSETS.fetch(new URL('/', ctx.request.url).toString());
};
