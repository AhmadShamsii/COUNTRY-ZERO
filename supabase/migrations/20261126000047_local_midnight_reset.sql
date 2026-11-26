-- 2026-11-26 (Ahmad, after comparing with Wordle): the daily set switches at each player's own local
-- midnight again (their saved time zone), not 00:00 UTC. Same puzzle for the same date everywhere.
-- No cooldown and any-order play stay as in migrations 41 and 46.
create or replace function public.player_today(p_user uuid default auth.uid())
returns date language sql stable security definer set search_path = public, pg_temp as $$
  select (now() at time zone public.player_timezone(p_user))::date
$$;
