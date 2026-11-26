import { renderCard } from '../../pages-lib/card';
import { fetchShare, headLine, squareCodes, type Env } from '../../pages-lib/share';

/** /og/<share id>.png: the 1200×630 preview card (score, round grid, logo). Never the hidden country. */
export const onRequestGet = async (ctx: { request: Request; env: Env; params: { file: string }; waitUntil: (p: Promise<unknown>) => void }) => {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL(ctx.request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  const id = String(ctx.params.file ?? '').replace(/\.png$/i, '');
  const share = await fetchShare(ctx.env, id);
  if (!share) return Response.redirect(new URL('/og-image.jpg', ctx.request.url).toString(), 302);
  const sh = share.sharer;
  const png = await renderCard({
    head: headLine(share),
    big: !sh ? `${share.round_count} ROUNDS` : sh.status === 'won' ? `${sh.score}/${sh.starting_points}` : `ROUND ${sh.rounds_played}/${share.round_count}`,
    squares: squareCodes(share),
    footer: sh ? 'CAN YOU BEAT THEM?' : 'CAN YOU SURVIVE?',
  });
  const res = new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
};
