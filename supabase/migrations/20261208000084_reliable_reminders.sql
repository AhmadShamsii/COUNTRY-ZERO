-- Reliable daily reminders (Ahmad 2026-12-08: "I only get the reminder once, never again").
-- Root cause: the hourly GitHub Actions schedule ran only 2-3 times a day (GitHub drops scheduled runs), and a player
-- was due only during the exact 11 AM local hour, so the 11 AM run almost never happened and no daily reminder was
-- ever sent (reminder_last_sent stayed empty for every player; the one that arrived was a manual test).
-- Fix:
--  1. pg_cron in the database calls the send-reminders Edge Function every hour (minute 2), on time.
--  2. A player stays due from the reminder hour until 3 hours later, so one late or missed run is caught up.
--  3. claim_reminder_internal marks a player as reminded atomically before sending, so the Edge Function and the
--     GitHub workflow (kept as a backup) never both send the same reminder.
--  4. The sender keys (VAPID for browser push, Resend for email) live in Supabase Vault. The GitHub workflow copies
--     them there from its secrets on every run; the function URL (reminder_function_url)
--     comes from the same workflow (REMINDER_FUNCTION_URL). Idempotent.

create extension if not exists pg_net;

create or replace function public.reminders_due_internal(p_now timestamptz default now())
returns table (user_id uuid, email text, language text, local_date date, push jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  with p as (
    select pr.user_id, pr.language, (p_now at time zone coalesce(tz.name, 'UTC')) as local_ts
    from public.profiles pr
    left join pg_timezone_names tz on tz.name = pr.timezone
    where pr.remind_daily
  )
  select p.user_id,
    (select u.email from auth.users u where u.id = p.user_id and not coalesce(u.is_anonymous, false)),
    p.language, p.local_ts::date,
    coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)) from public.push_subscriptions s where s.user_id = p.user_id), '[]')
  from p join public.profiles pr on pr.user_id = p.user_id
  where extract(hour from p.local_ts) between public.cfg_int('reminder_hour', 11) and public.cfg_int('reminder_hour', 11) + 3
    and pr.reminder_last_sent is distinct from p.local_ts::date
    and not exists (select 1 from public.attempts a where a.user_id = p.user_id and a.kind = 'daily' and a.schedule_date = p.local_ts::date and not a.is_recovery)
$$;

/** Marks today's reminder as taken; false when another sender already took it. */
create or replace function public.claim_reminder_internal(p_user uuid, p_date date)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.profiles set reminder_last_sent = p_date where user_id = p_user and reminder_last_sent is distinct from p_date;
  return found;
end $$;

/** Gives a claimed reminder back when nothing could be sent, so a later run retries it. */
create or replace function public.unclaim_reminder_internal(p_user uuid, p_date date)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set reminder_last_sent = null where user_id = p_user and reminder_last_sent = p_date;
$$;

/** Stores one reminder_* key in Vault (insert or update). */
create or replace function public.set_reminder_key_internal(p_name text, p_value text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if p_name !~ '^reminder_[a-z_]+$' or coalesce(p_value, '') = '' then return; end if;
  select id into v_id from vault.secrets where name = p_name;
  if v_id is null then perform vault.create_secret(p_value, p_name);
  elsif (select decrypted_secret from vault.decrypted_secrets where id = v_id) is distinct from p_value then perform vault.update_secret(v_id, p_value);
  end if;
end $$;

/** All reminder_* keys, for the Edge Function (service role only). */
create or replace function public.reminder_keys_internal()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}') from vault.decrypted_secrets where name like 'reminder\_%';
$$;

-- Shared secret between the cron call and the Edge Function.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'reminder_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'reminder_cron_secret');
  end if;
end $$;

/** Called by pg_cron every hour: asks the send-reminders Edge Function to send what is due. */
create or replace function public.trigger_reminders_internal()
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  k jsonb := public.reminder_keys_internal();
begin
  if k->>'reminder_function_url' is null then return null; end if;
  return net.http_post(
    url := k->>'reminder_function_url',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', k->>'reminder_cron_secret'),
    timeout_milliseconds := 60000);
end $$;

revoke execute on function public.reminders_due_internal(timestamptz) from public, anon, authenticated;
revoke execute on function public.claim_reminder_internal(uuid, date) from public, anon, authenticated;
revoke execute on function public.unclaim_reminder_internal(uuid, date) from public, anon, authenticated;
revoke execute on function public.set_reminder_key_internal(text, text) from public, anon, authenticated;
revoke execute on function public.reminder_keys_internal() from public, anon, authenticated;
revoke execute on function public.trigger_reminders_internal() from public, anon, authenticated;
grant execute on function public.reminders_due_internal(timestamptz) to service_role;
grant execute on function public.claim_reminder_internal(uuid, date) to service_role;
grant execute on function public.unclaim_reminder_internal(uuid, date) to service_role;
grant execute on function public.reminder_keys_internal() to service_role;
grant execute on function public.drop_push_subscription_internal(text) to service_role;

do $$
begin
  perform cron.unschedule('kliminate-reminders') where exists (select 1 from cron.job where jobname = 'kliminate-reminders');
  perform cron.schedule('kliminate-reminders', '2 * * * *', 'select public.trigger_reminders_internal()');
exception when others then
  raise notice 'pg_cron not available here: reminders rely on the GitHub workflow (%).', sqlerrm;
end $$;
