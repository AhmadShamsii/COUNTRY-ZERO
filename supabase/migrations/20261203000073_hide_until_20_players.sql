-- Phase 5 (Ahmad 2026-12-03): leaderboards stay hidden until 20 players have played that day (weekly: that week),
-- and "You got further than X% of players" is hidden while fewer than 20 players have finished the puzzle.
-- Practice (archive) plays never count. Idempotent.

insert into public.game_config (key, value, is_public, description) values ('leaderboard_min_players', '20'::jsonb, true, 'Leaderboards and "further than X%" stay hidden until this many players have played')
on conflict (key) do nothing;

CREATE OR REPLACE FUNCTION public.get_leaderboard(p_kind text, p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user uuid := public.require_user();
  v_from date;
  v_to date;
  v_players int;
  v_min int := public.cfg_int('leaderboard_min_players', 20);
begin
  if p_kind = 'daily' then v_from := p_date; v_to := p_date;
  elsif p_kind = 'weekly' then v_from := date_trunc('week', p_date)::date; v_to := v_from + 6;
  else raise exception 'kind_invalid'; end if;
  select count(distinct a.user_id) into v_players from public.attempts a
  where a.kind = 'daily' and a.schedule_date between v_from and v_to and a.status <> 'in_progress' and not a.is_recovery;
  if v_players < v_min then
    return jsonb_build_object('kind', p_kind, 'from', v_from, 'to', v_to, 'rows', '[]'::jsonb, 'me', null,
      'locked', true, 'players', v_players, 'min_players', v_min);
  end if;
  return (
    with totals as (
      select a.user_id, count(*) filter (where a.status = 'won')::int as wins, count(*)::int as played,
             100.0 * sum(a.correct_count) / nullif(sum(a.correct_count + a.missed_count + a.incorrect_count), 0) as acc
      from public.attempts a where a.kind = 'daily' and a.schedule_date between v_from and v_to and a.status <> 'in_progress' and not a.is_recovery
      group by a.user_id
    ), ranked as (
      -- Wins first, then accuracy. Equal wins and accuracy share a rank.
      select t.*, rank() over (order by t.wins desc, coalesce(t.acc, 0) desc) as rnk, p.display_name, p.public_id, p.country, p.avatar
      from totals t join public.profiles p on p.user_id = t.user_id
    )
    select jsonb_build_object('kind', p_kind, 'from', v_from, 'to', v_to, 'locked', false, 'players', v_players, 'min_players', v_min,
      'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rnk, 'display_name', display_name, 'player_id', public_id, 'country', country, 'avatar', avatar,
        'wins', wins, 'accuracy', round(coalesce(acc, 0))::int, 'played', played, 'is_me', user_id = v_user) order by rnk, display_name)
        from (select * from ranked order by rnk, display_name limit 50) r), '[]'),
      'me', (select jsonb_build_object('rank', rnk, 'wins', wins, 'accuracy', round(coalesce(acc, 0))::int, 'played', played) from ranked where user_id = v_user))
  );
end $function$;

-- share_attempt: beat_pct is null until 20 players (this one included) have finished the puzzle.
do $$
declare
  v_def text := pg_get_functiondef('public.share_attempt(uuid)'::regprocedure);
  v_old text := $q$'beat_pct', case when v_total = 0 then 50 else$q$;
  v_new text := $q$'beat_pct', case when v_total + 1 < public.cfg_int('leaderboard_min_players', 20) then null when v_total = 0 then 50 else$q$;
begin
  if position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'share_attempt: beat_pct expression not found'; end if;
  execute replace(v_def, v_old, v_new);
end $$;
