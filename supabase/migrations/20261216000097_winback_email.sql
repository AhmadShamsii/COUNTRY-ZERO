-- Win-back email (Ahmad 2026-12-16): a signed-in player who played the daily puzzle and then skipped 3 days gets ONE
-- email, "Your streak is waiting", with today's region. One email per absence: nothing more until they play again
-- and drop off again. Sent by the send-reminders Edge Function on its hourly pg_cron call (migration 084), in the
-- same 11 AM local window as the daily reminder. Players with the daily reminder on are skipped (they already get an
-- email every day). Opt-out: one-click link in the email (/unsubscribe, signed token, no login needed) and a switch
-- in the profile. Idempotent.

alter table public.profiles add column if not exists winback_emails boolean not null default true;
alter table public.profiles add column if not exists winback_sent_at timestamptz;

-- Key for the unsubscribe link token (not named reminder_*, so the Edge Function never receives it).
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'winback_unsubscribe_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'winback_unsubscribe_key');
  end if;
end $$;

create or replace function public.winback_token_internal(p_user uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select encode(extensions.hmac(p_user::text, (select decrypted_secret from vault.decrypted_secrets where name = 'winback_unsubscribe_key'), 'sha256'), 'hex')
$$;

/**
 * Sender only: players to win back now. Signed-in with an email, win-back emails on, daily reminder off, local time in
 * the reminder window, last daily puzzle 4 to 30 days ago by their local date (3 or more days skipped), and no
 * win-back email since that last game.
 */
create or replace function public.winback_due_internal(p_now timestamptz default now())
returns table (user_id uuid, email text, language text, local_date date, last_played date, days_played int, puzzle_no int, due jsonb, token text)
language sql stable security definer set search_path = public, pg_temp as $$
  with p as (
    select pr.user_id, pr.language, pr.winback_sent_at, (p_now at time zone coalesce(tz.name, 'UTC')) as local_ts
    from public.profiles pr
    left join pg_timezone_names tz on tz.name = pr.timezone
    where pr.winback_emails and not pr.remind_daily
  ), g as (
    select p.*, x.last_date, x.last_at, x.days
    from p
    cross join lateral (
      select max(a.schedule_date) as last_date, max(a.started_at) as last_at, count(distinct a.schedule_date)::int as days
      from public.attempts a where a.user_id = p.user_id and a.kind = 'daily' and not a.is_recovery
    ) x
    where x.last_date is not null
  )
  select g.user_id, u.email, g.language, g.local_ts::date, g.last_date, g.days,
    public.puzzle_number(g.local_ts::date), public.daily_due(g.local_ts::date), public.winback_token_internal(g.user_id)
  from g
  join auth.users u on u.id = g.user_id and not coalesce(u.is_anonymous, false) and u.email is not null and u.email_confirmed_at is not null
  where extract(hour from g.local_ts) between public.cfg_int('reminder_hour', 11) and public.cfg_int('reminder_hour', 11) + 3
    and g.local_ts::date - g.last_date between 4 and 30
    and (g.winback_sent_at is null or g.winback_sent_at < g.last_at)
  limit 500
$$;

/** Marks the win-back email as taken; false when another run already sent it. */
create or replace function public.claim_winback_internal(p_user uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_last timestamptz := (select max(started_at) from public.attempts where user_id = p_user and kind = 'daily' and not is_recovery);
begin
  update public.profiles set winback_sent_at = now()
  where user_id = p_user and winback_emails and (winback_sent_at is null or winback_sent_at < v_last)
    and v_last < now() - interval '3 days'; -- still away (a game started after the due list was read cancels it)
  return found;
end $$;

/** Gives a claim back when the email could not be sent, so a later run retries. */
create or replace function public.unclaim_winback_internal(p_user uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set winback_sent_at = null where user_id = p_user and winback_sent_at > now() - interval '10 minutes';
$$;

/** One-click unsubscribe from the email link (no login). True when the token matches. */
create or replace function public.winback_unsubscribe(p_user uuid, p_token text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_user is null or p_token is null or p_token <> public.winback_token_internal(p_user) then return false; end if;
  update public.profiles set winback_emails = false where user_id = p_user;
  return true;
end $$;

/** The caller's win-back email setting (profile switch). */
create or replace function public.get_winback()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select winback_emails from public.profiles where user_id = public.require_user()
$$;

create or replace function public.set_winback(p_on boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
begin
  update public.profiles set winback_emails = coalesce(p_on, false) where user_id = v_user;
  return coalesce(p_on, false);
end $$;

revoke execute on function public.winback_token_internal(uuid) from public, anon, authenticated;
revoke execute on function public.winback_due_internal(timestamptz) from public, anon, authenticated;
revoke execute on function public.claim_winback_internal(uuid) from public, anon, authenticated;
revoke execute on function public.unclaim_winback_internal(uuid) from public, anon, authenticated;
revoke execute on function public.get_winback() from public, anon;
revoke execute on function public.set_winback(boolean) from public, anon;
grant execute on function public.winback_due_internal(timestamptz) to service_role;
grant execute on function public.claim_winback_internal(uuid) to service_role;
grant execute on function public.unclaim_winback_internal(uuid) to service_role;
grant execute on function public.winback_unsubscribe(uuid, text) to anon, authenticated;
grant execute on function public.get_winback() to authenticated;
grant execute on function public.set_winback(boolean) to authenticated;
