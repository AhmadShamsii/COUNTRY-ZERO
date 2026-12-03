-- Ahmad 2026-12-03: no "opens once 20 players have played" message. The Leaderboard link is hidden until a board
-- has 20 players; Weekly shows once the week has 20, Daily once that day has 20. Idempotent.

/** Which boards are open for a date: { daily, weekly }. Visitors may ask, so the link can be hidden for them too. */
create or replace function public.leaderboard_open(p_date date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select count(distinct a.user_id) filter (where a.schedule_date = p_date) as day,
           count(distinct a.user_id) as week
    from public.attempts a
    where a.kind = 'daily' and a.status <> 'in_progress' and not a.is_recovery
      and a.schedule_date between date_trunc('week', p_date)::date and date_trunc('week', p_date)::date + 6
  )
  select jsonb_build_object('daily', day >= public.cfg_int('leaderboard_min_players', 20),
                            'weekly', week >= public.cfg_int('leaderboard_min_players', 20))
  from c
$$;
revoke execute on function public.leaderboard_open(date) from public;
grant execute on function public.leaderboard_open(date) to anon, authenticated;
