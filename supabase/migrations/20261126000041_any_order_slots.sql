-- 2026-11-26 (Ahmad): the three World challenges of a day can be played in any order.
-- No "finish the previous challenge first" lock. The 12h cooldown still starts only once every
-- challenge of the day is finished (migration 40).
create or replace function public.slot_block_reason(p_user uuid, p_date date, p_slot integer)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $function$
declare
  v_today date := public.player_today(p_user);
  v_att public.attempts;
  v_state public.player_state;
  v_window int := public.cfg_int('recovery_days', 7);
  v_cid uuid;
begin
  select s.challenge_id into v_cid from public.schedule_slots s join public.schedule_days d using (schedule_date)
  where s.schedule_date = p_date and s.slot = p_slot and d.status = 'published';
  if v_cid is null then return 'not_published'; end if;
  select * into v_att from public.attempts where user_id = p_user and challenge_id = v_cid and kind = 'daily';
  if v_att.id is not null then return case when v_att.status = 'in_progress' then 'resume' else 'already_attempted' end; end if;
  if p_date > v_today then return 'not_yet_available'; end if;
  if p_date < v_today - (v_window - 1) then return 'expired'; end if;
  -- Cooldown wins over every other block, so the player always sees when they can play next.
  select * into v_state from public.player_state where user_id = p_user;
  if v_state.cooldown_until is not null and v_state.cooldown_until > now() then return 'cooldown_active'; end if;
  if exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and status = 'in_progress') then return 'other_attempt_in_progress'; end if;
  return null;
end $function$;
