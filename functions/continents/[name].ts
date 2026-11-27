import { continentPage } from '../../pages-lib/seo';
import { renderPage } from '../../pages-lib/render';
import type { Env } from '../../pages-lib/share';

export const onRequestGet = async (ctx: { request: Request; env: Env; params: { name: string } }) => {
  const page = continentPage(String(ctx.params.name ?? ''));
  return page ? renderPage(ctx.env, ctx.request, page) : ctx.env.ASSETS.fetch(new URL('/', ctx.request.url).toString());
};
