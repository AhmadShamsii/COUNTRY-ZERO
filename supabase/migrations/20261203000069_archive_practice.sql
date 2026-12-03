-- Follow-up 2026-12 (Ahmad): archive games are "Practice".
--   A missed puzzle from the last 7 days can still be played from the archive (attempts.is_recovery).
--   Practice games stay in the player's history (marked practice) but never count toward the
--   leaderboard, streaks (already excluded), achievements, profile statistics or the daily
--   percentages other players see ("you beat N%", "only X% aced this round").
-- Every patch checks for 'is_recovery' first, so re-running changes nothing.
do $$
declare
  d text;
  o text;
begin
  -- Leaderboard: daily and weekly ranks count only on-the-day games.
  d := pg_get_functiondef('public.get_leaderboard(text, date)'::regprocedure);
  if position('is_recovery' in d) = 0 then
    o := d;
    d := replace(d, $x$a.schedule_date between v_from and v_to and a.status <> 'in_progress'$x$,
                    $x$a.schedule_date between v_from and v_to and a.status <> 'in_progress' and not a.is_recovery$x$);
    if d = o then raise exception 'get_leaderboard patch failed'; end if;
    execute d;
  end if;

  -- Achievements.
  d := pg_get_functiondef('public.achievement_metrics(uuid)'::regprocedure);
  if position('is_recovery' in d) = 0 then
    o := d;
    d := replace(d, $x$where x.user_id = p_user and x.status <> 'in_progress'$x$,
                    $x$where x.user_id = p_user and x.status <> 'in_progress' and not x.is_recovery$x$);
    if d = o then raise exception 'achievement_metrics patch failed'; end if;
    execute d;
  end if;

  -- Profile statistics (own and public): counts skip practice, the recent-games list keeps it, marked.
  d := pg_get_functiondef('public.profile_stats(uuid, integer)'::regprocedure);
  if position('is_recovery' in d) = 0 then
    o := d;
    d := replace(d, $x$with a as (
      select x.id,$x$, $x$with a_all as (
      select x.is_recovery, x.id,$x$);
    d := replace(d, $x$where x.user_id = p_user and x.status <> 'in_progress'
    )$x$, $x$where x.user_id = p_user and x.status <> 'in_progress'
    ), a as (select * from a_all where not is_recovery)$x$);
    d := replace(d, $x$correct_count, missed_count, incorrect_count
          from a order by finished_at desc limit v_limit$x$, $x$correct_count, missed_count, incorrect_count, is_recovery as practice
          from a_all order by finished_at desc limit v_limit$x$);
    if position('from a_all order by' in d) = 0 or position('a as (select * from a_all' in d) = 0 then raise exception 'profile_stats patch failed'; end if;
    execute d;
  end if;

  -- My stats (played, won, best score, accuracy, perfect games).
  d := pg_get_functiondef('public.get_my_stats()'::regprocedure);
  if position('user_id = v_user and not is_recovery)' in d) = 0 then
    o := d;
    d := replace(d, $x$from public.attempts where user_id = v_user);$x$, $x$from public.attempts where user_id = v_user and not is_recovery);$x$);
    if d = o then raise exception 'get_my_stats patch failed'; end if;
    execute d;
  end if;

  -- Daily percentages shown to other players use on-the-day games only.
  d := pg_get_functiondef('public.share_attempt(uuid)'::regprocedure);
  if position('is_recovery' in d) = 0 then
    o := d;
    d := replace(d, $x$o.status <> 'in_progress' and o.user_id <> v_user$x$, $x$o.status <> 'in_progress' and o.user_id <> v_user and not o.is_recovery$x$);
    if d = o then raise exception 'share_attempt patch failed'; end if;
    execute d;
  end if;

  -- History list: mark practice games.
  d := pg_get_functiondef('public.get_my_history(integer, integer)'::regprocedure);
  if position('is_recovery' in d) = 0 then
    o := d;
    d := replace(d, $x$c.retired_at is not null as retired
      from public.attempts x$x$, $x$c.retired_at is not null as retired, x.is_recovery as practice
      from public.attempts x$x$);
    d := replace(d, $x$correct_count, missed_count, incorrect_count, retired
          from a$x$, $x$correct_count, missed_count, incorrect_count, retired, practice
          from a$x$);
    if position(', practice' in d) = 0 or position('as practice' in d) = 0 then raise exception 'get_my_history patch failed'; end if;
    execute d;
  end if;
end $$;
