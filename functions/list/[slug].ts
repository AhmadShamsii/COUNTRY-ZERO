import { listBySlug, listPage } from '../../pages-lib/lists';
import { fetchQuizzes, html } from '../../pages-lib/quiz';
import { SUPABASE_KEY, SUPABASE_URL, type Env } from '../../pages-lib/share';

/** /list/<slug>: a country list built from cited datasets. Unknown slugs go to the list index (301). */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { slug: string } }) => {
  const list = listBySlug(String(ctx.params.slug ?? '').toLowerCase());
  if (!list) return new Response(null, { status: 301, headers: { location: '/list', 'cache-control': 'public, max-age=600' } });
  return html(listPage(list, await fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY)));
};
