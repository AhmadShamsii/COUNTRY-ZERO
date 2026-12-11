import { eliminationGamePage } from '../pages-lib/landing';
import { fetchQuizzes, html } from '../pages-lib/quiz';
import { SUPABASE_KEY, SUPABASE_URL, type Env } from '../pages-lib/share';

/** "Erase countries" landing page; example clues come from the quiz RPC and are left out if it fails. */
export const onRequestGet = async (ctx: { env: Env }) => html(eliminationGamePage(await fetchQuizzes(ctx.env, SUPABASE_URL, SUPABASE_KEY)));
