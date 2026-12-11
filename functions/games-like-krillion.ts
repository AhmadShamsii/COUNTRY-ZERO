import { gamesLikeKrillionPage } from '../pages-lib/landing';
import { fetchQuizzes, html } from '../pages-lib/quiz';
import { SUPABASE_KEY, SUPABASE_URL, type Env } from '../pages-lib/share';

/** Fair "similar games" page for people searching for Krillion-style games. */
export const onRequestGet = async (ctx: { env: Env }) => html(gamesLikeKrillionPage(await fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY)));
