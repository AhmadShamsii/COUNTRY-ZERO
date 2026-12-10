import { buildCountries, countryPage, fetchQuizzes, html } from '../../pages-lib/quiz';
import { SUPABASE_KEY, SUPABASE_URL, type Env } from '../../pages-lib/share';

/** /country/<slug>: every published clue a country belongs to. Unknown slugs 301 to /country. */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { slug: string } }) => {
  const slug = String(ctx.params.slug ?? '').toLowerCase();
  const all = await fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY);
  if (!all) return ctx.env.ASSETS.fetch(new URL('/', ctx.request.url).toString());
  const hub = buildCountries(all).find((c) => c.slug === slug);
  if (!hub) return new Response(null, { status: 301, headers: { location: '/country', 'cache-control': 'public, max-age=600' } });
  return html(countryPage(hub));
};
