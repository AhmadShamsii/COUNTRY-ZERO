-- 2026-11-26 (P1 item 8): "You got further than X% of players" on the end-of-game screens.
-- share_attempt also returns beat_pct: the share of other finished players of the same challenge who
-- reached fewer rounds (or the same rounds with a lower score). The first player of a challenge sees 50 (Ahmad).
create or replace function public.share_attempt(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_a public.attempts;
  v_streak int := 0;
  v_total int;
  v_below int;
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
  select count(*), count(*) filter (where o.current_round < v_a.current_round
      or (o.current_round = v_a.current_round and coalesce(o.score, 0) < coalesce(v_a.score, 0)))
  into v_total, v_below
  from public.attempts o
  where o.challenge_id = v_a.challenge_id and o.id <> v_a.id and o.status <> 'in_progress';
  return jsonb_build_object('share_id', v_a.share_id, 'puzzle_no', public.puzzle_number(v_a.schedule_date),
    'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0), 'streak', v_streak,
    'beat_pct', case when v_total = 0 then 50 else round(100.0 * v_below / v_total)::int end);
end $$;
