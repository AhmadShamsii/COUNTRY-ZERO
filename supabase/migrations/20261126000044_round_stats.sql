-- 2026-11-26 (P2 item 10): share_attempt also returns round_pct {round_no: % of other players who aced it}.
-- Same as migration 43 otherwise.
create or replace function public.share_attempt(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_a public.attempts;
  v_streak int := 0;
  v_total int;
  v_below int;
  v_round_pct jsonb := null;
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = v_user for update;
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_a.status = 'in_progress' then raise exception 'attempt_not_finished'; end if;
  if v_a.share_id is null then
    v_a.share_id := public.new_share_id();
    update public.attempts set share_id = v_a.share_id where id = v_a.id;
  end if;
  begin
    v_streak := coalesce((public.get_my_stats() ->> 'streak')::int, 0);
  exception when others then v_streak := 0;
  end;
  with best as (
    select distinct on (o.user_id) o.current_round, coalesce(o.score, 0) as score
    from public.attempts o
    where o.challenge_id = v_a.challenge_id and o.status <> 'in_progress' and o.user_id <> v_user
    order by o.user_id, o.current_round desc, coalesce(o.score, 0) desc
  )
  select count(*), count(*) filter (where b.current_round < v_a.current_round
      or (b.current_round = v_a.current_round and b.score < coalesce(v_a.score, 0)))
  into v_total, v_below
  from best b;
  -- P2 item 10: per round, the share of other players who reached it and lost no points on it.
  -- Shown only once 5 other players have finished, so early numbers aren't misleading.
  if v_total >= 5 then -- v_total = other players (one best attempt each)
    select jsonb_object_agg(s.round_no::text, s.pct) into v_round_pct from (
      select r.round_no, round(100.0 * count(*) filter (where r.points_lost = 0) / count(*))::int as pct
      from public.attempt_rounds r
      join (select distinct on (o.user_id) o.id from public.attempts o  -- each other player's first finished try
            where o.challenge_id = v_a.challenge_id and o.status <> 'in_progress' and o.user_id <> v_user
            order by o.user_id, o.started_at) f on f.id = r.attempt_id
      group by r.round_no) s;
  end if;
  return jsonb_build_object('round_pct', v_round_pct, 'share_id', v_a.share_id, 'puzzle_no', public.puzzle_number(v_a.schedule_date),
    'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0), 'streak', v_streak,
    'beat_pct', case when v_total = 0 then 50 else round(100.0 * v_below / v_total)::int end);
end $$;
