-- Review finding (2026-12-03): turning reminders on could change profiles.timezone without the 24-hour limit that
-- update_profile enforces, and player_today() uses that time zone to decide which daily puzzle a player may open.
-- set_reminder now changes the time zone only when the last change is over 24 hours old, and records the change.
-- Otherwise the reminder is still turned on and the current time zone is kept. Idempotent.

create or replace function public.set_reminder(p_on boolean, p_timezone text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
begin
  update public.profiles set remind_daily = coalesce(p_on, false) where user_id = v_user;
  if p_on and p_timezone is not null and public.valid_timezone(p_timezone) then
    update public.profiles set timezone = p_timezone, timezone_changed_at = now()
    where user_id = v_user and timezone is distinct from p_timezone
      and (timezone_changed_at is null or timezone_changed_at <= now() - interval '24 hours');
  end if;
  if not coalesce(p_on, false) then delete from public.push_subscriptions where user_id = v_user; end if;
  return public.get_reminder();
end $$;
grant execute on function public.set_reminder(boolean, text) to authenticated;
revoke execute on function public.set_reminder(boolean, text) from public, anon;
