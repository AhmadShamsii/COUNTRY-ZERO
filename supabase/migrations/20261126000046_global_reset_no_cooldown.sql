-- 2026-11-26 (Ahmad): no cooldown, and the daily set switches at the same moment for everyone.
-- 1. "Today" is the UTC date for every player, so new World challenges unlock worldwide at 00:00 UTC
--    (the player's saved time zone no longer moves the reset).
-- 2. Finishing the day's challenges no longer starts a cooldown, and running cooldowns are cleared.
--    slot_block_reason still checks cooldown_until, but nothing sets it any more.
create or replace function public.player_today(p_user uuid default auth.uid())
returns date language sql stable security definer set search_path = public, pg_temp as $$
  select (now() at time zone 'UTC')::date
$$;

do $patch$
declare
  v_def text := pg_get_functiondef('public.submit_round(uuid, integer, text[], uuid)'::regprocedure);
  v_old text := 'v_cool := v_status <> ''in_progress'' and not exists (select 1 from public.schedule_slots s where s.schedule_date = v_a.schedule_date and s.challenge_id <> v_a.challenge_id and not exists (select 1 from public.attempts x where x.user_id = v_user and x.challenge_id = s.challenge_id and x.kind = ''daily'' and x.status <> ''in_progress''));';
  v_new text := 'v_cool := false; -- no cooldown (migration 46)';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'submit_round cooldown line not found'; end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

update public.player_state set cooldown_until = null, cooldown_reason = null where cooldown_until is not null;
