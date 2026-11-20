-- Country Zero: reliable feedback and contact delivery (2026-11-20).
--   * Every submission is stored first (the source of truth), then emailed by the send-feedback Edge Function.
--   * Delivery is tracked per message with retries and backoff; permanent failures are kept for the admin.
--   * The recipient address is never stored here: it lives only in the Edge Function's secrets.
--   * Duplicate protection: a client request id (idempotent retries) and identical text from the same player
--     within 10 minutes. Spam protection: rate limit, a hidden honeypot field, and a minimum fill time.
-- Backward compatible: the old submit_feedback(text, text, text) keeps working and queues delivery too.

alter table public.feedback add column if not exists category text not null default 'other';
alter table public.feedback add column if not exists reply_email text;
alter table public.feedback add column if not exists context jsonb not null default '{}';
alter table public.feedback add column if not exists request_id uuid;
alter table public.feedback add column if not exists delivery_status text not null default 'pending';
alter table public.feedback add column if not exists delivery_attempts int not null default 0;
alter table public.feedback add column if not exists next_attempt_at timestamptz not null default now();
alter table public.feedback add column if not exists delivery_locked_until timestamptz;
alter table public.feedback add column if not exists delivered_at timestamptz;
alter table public.feedback add column if not exists provider_message_id text;
alter table public.feedback add column if not exists last_error text;
alter table public.feedback add column if not exists review_status text not null default 'new';
alter table public.feedback add column if not exists reviewed_by uuid references auth.users (id) on delete set null;
alter table public.feedback add column if not exists reviewed_at timestamptz;
alter table public.feedback add column if not exists admin_note text;

do $do$ begin
  alter table public.feedback add constraint feedback_category_check check (category in ('bug', 'idea', 'question', 'content', 'account', 'other'));
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.feedback add constraint feedback_delivery_check check (delivery_status in ('pending', 'sending', 'sent', 'retrying', 'failed', 'not_configured'));
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.feedback add constraint feedback_review_check check (review_status in ('new', 'reviewed', 'resolved'));
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.feedback add constraint feedback_reply_email_check check (reply_email is null or (char_length(reply_email) <= 254 and reply_email ~ '^[^\s@<>",;:()\[\]\\]+@[^\s@<>",;:()\[\]\\]+\.[A-Za-z]{2,}$'));
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.feedback add constraint feedback_context_size check (pg_column_size(context) < 2000);
exception when duplicate_object then null; end $do$;
create unique index if not exists feedback_request_uniq on public.feedback (user_id, request_id) where request_id is not null;
create index if not exists feedback_due_idx on public.feedback (next_attempt_at) where delivery_status in ('pending', 'retrying', 'not_configured');

-- Messages stored before delivery existed were never emailed: they start as 'pending' (column default) and are sent once.

-- Strips control characters (including CR/LF, which could inject email headers) and trims.
create or replace function public.clean_text(p text, p_max int, p_keep_newlines boolean default false)
returns text language sql immutable set search_path = '' as $fn$
  select nullif(left(trim(case when p_keep_newlines
      then regexp_replace(replace(coalesce(p, ''), E'\r\n', E'\n'), E'[\\x00-\\x09\\x0B-\\x1F\\x7F]', '', 'g')
      else regexp_replace(coalesce(p, ''), E'[\\x00-\\x1F\\x7F]', ' ', 'g') end), p_max), '')
$fn$;

-- ------------------------------------------------------------------ submit
-- Returns {id, duplicate, delivery_status}. Stores first; delivery happens afterwards.
create or replace function public.submit_feedback_v2(p_kind text, p_category text, p_message text, p_email text, p_context jsonb,
  p_request_id uuid, p_honeypot text default null, p_elapsed_ms int default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_kind text := coalesce(nullif(p_kind, ''), 'feedback');
  v_cat text := coalesce(nullif(p_category, ''), 'other');
  v_msg text := public.clean_text(p_message, 4000, true);
  v_email text := lower(public.clean_text(p_email, 254));
  v_ctx jsonb := '{}';
  v_row public.feedback;
begin
  if v_kind not in ('feedback', 'contact') then raise exception 'feedback_invalid'; end if;
  if v_cat not in ('bug', 'idea', 'question', 'content', 'account', 'other') then raise exception 'feedback_invalid'; end if;
  if v_msg is null or char_length(v_msg) < 5 then raise exception 'feedback_too_short'; end if;
  if char_length(v_msg) > 2000 then raise exception 'feedback_too_long'; end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^\s@<>",;:()\[\]\\]+@[^\s@<>",;:()\[\]\\]+\.[A-Za-z]{2,}$') then
    raise exception 'email_invalid';
  end if;

  -- Same request again (a retry after a network error): return the stored message, never a second copy.
  if p_request_id is not null then
    select * into v_row from public.feedback where user_id = v_user and request_id = p_request_id;
    if v_row.id is not null then
      return jsonb_build_object('id', v_row.id, 'duplicate', true, 'delivery_status', v_row.delivery_status);
    end if;
  end if;

  -- Spam traps: a filled hidden field or a form sent faster than a person can type is accepted silently but not stored.
  if coalesce(p_honeypot, '') <> '' or (p_elapsed_ms is not null and p_elapsed_ms < 1500) then
    perform public.log_event('feedback_spam_blocked', jsonb_build_object('honeypot', coalesce(p_honeypot, '') <> ''));
    return jsonb_build_object('id', null, 'duplicate', false, 'delivery_status', 'sent');
  end if;

  perform public.hit_rate_limit('feedback:' || v_user, 5, 600);

  -- The same text from the same player in the last 10 minutes is a duplicate.
  select * into v_row from public.feedback
  where user_id = v_user and message = v_msg and created_at > now() - interval '10 minutes'
  order by created_at desc limit 1;
  if v_row.id is not null then
    return jsonb_build_object('id', v_row.id, 'duplicate', true, 'delivery_status', v_row.delivery_status);
  end if;

  -- Context: only short, known keys (no free-form data).
  if jsonb_typeof(p_context) = 'object' then
    select coalesce(jsonb_object_agg(k, left(v, 80)), '{}') into v_ctx
    from (select key k, public.clean_text(value #>> '{}', 80) v from jsonb_each(p_context)
          where key in ('mode', 'continent', 'attempt_id', 'challenge_id', 'round', 'page', 'language')) x
    where v is not null;
  end if;

  insert into public.feedback (user_id, kind, category, message, contact, reply_email, context, request_id)
  values (v_user, v_kind, v_cat, v_msg, v_email, v_email, v_ctx, p_request_id)
  returning * into v_row;
  perform public.log_event('feedback_submitted', jsonb_build_object('kind', v_kind, 'category', v_cat));
  return jsonb_build_object('id', v_row.id, 'duplicate', false, 'delivery_status', v_row.delivery_status);
end $fn$;

-- The original RPC now stores through the same path (delivery queued).
create or replace function public.submit_feedback(p_kind text, p_message text, p_contact text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.submit_feedback_v2(p_kind, 'other', p_message,
    case when p_contact ~ '@' then p_contact end, '{}'::jsonb, null, null, null);
end $fn$;

-- ------------------------------------------------------------------ delivery queue (service role only)
-- Claims up to p_limit due messages (or one specific id) for sending, so two workers never send the same message.
create or replace function public.feedback_claim_for_delivery(p_limit int default 10, p_id bigint default null)
returns setof public.feedback language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  return query
  update public.feedback f set delivery_status = 'sending', delivery_locked_until = now() + interval '2 minutes',
    delivery_attempts = f.delivery_attempts + 1
  where f.id in (
    select id from public.feedback
    where (p_id is null or id = p_id)
      and (delivery_status in ('pending', 'retrying', 'not_configured') or (delivery_status = 'sending' and delivery_locked_until < now()))
      and next_attempt_at <= now()
    order by next_attempt_at limit greatest(1, least(coalesce(p_limit, 10), 50))
    for update skip locked)
  returning f.*;
end $fn$;

-- Records the result of one send. Temporary failures retry after 1, 5, 30, 120 and 720 minutes; then 'failed'.
create or replace function public.feedback_mark_delivery(p_id bigint, p_ok boolean, p_error text default null,
  p_permanent boolean default false, p_provider_id text default null, p_not_configured boolean default false)
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_row public.feedback;
  v_delays int[] := array[1, 5, 30, 120, 720];
  v_status text;
begin
  select * into v_row from public.feedback where id = p_id for update;
  if v_row.id is null then raise exception 'not_found'; end if;
  if v_row.delivery_status = 'sent' then return 'sent'; end if;
  if p_ok then
    v_status := 'sent';
    update public.feedback set delivery_status = v_status, delivered_at = now(), provider_message_id = left(p_provider_id, 200),
      last_error = null, delivery_locked_until = null where id = p_id;
  elsif p_not_configured then
    -- Not a failure of this message: keep it queued and try again later, without using up attempts.
    v_status := 'not_configured';
    update public.feedback set delivery_status = v_status, delivery_attempts = greatest(0, delivery_attempts - 1),
      next_attempt_at = now() + interval '30 minutes', last_error = 'email_not_configured', delivery_locked_until = null where id = p_id;
  elsif p_permanent or v_row.delivery_attempts >= array_length(v_delays, 1) + 1 then
    v_status := 'failed';
    update public.feedback set delivery_status = v_status, last_error = left(p_error, 300), delivery_locked_until = null where id = p_id;
  else
    v_status := 'retrying';
    update public.feedback set delivery_status = v_status, last_error = left(p_error, 300), delivery_locked_until = null,
      next_attempt_at = now() + make_interval(mins => v_delays[least(greatest(v_row.delivery_attempts, 1), array_length(v_delays, 1))]) where id = p_id;
  end if;
  return v_status;
end $fn$;

-- ------------------------------------------------------------------ admin
create or replace function public.admin_list_feedback()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'category', f.category, 'message', f.message,
    'contact', coalesce(f.reply_email, f.contact), 'context', f.context, 'created_at', f.created_at, 'display_name', coalesce(p.display_name, '—'),
    'delivery_status', f.delivery_status, 'delivery_attempts', f.delivery_attempts, 'delivered_at', f.delivered_at,
    'next_attempt_at', f.next_attempt_at, 'last_error', f.last_error,
    'review_status', f.review_status, 'reviewed_at', f.reviewed_at, 'admin_note', f.admin_note) order by f.created_at desc)
    from (select * from public.feedback order by created_at desc limit 500) f left join public.profiles p on p.user_id = f.user_id), '[]');
end $fn$;

create or replace function public.admin_update_feedback(p_id bigint, p_review_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  if p_review_status not in ('new', 'reviewed', 'resolved') then raise exception 'status_invalid'; end if;
  update public.feedback set review_status = p_review_status, admin_note = public.clean_text(p_note, 1000, true),
    reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  if not found then raise exception 'not_found'; end if;
end $fn$;

-- Puts a failed or waiting message back in the queue (the Edge Function then sends it).
create or replace function public.admin_retry_feedback(p_id bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  update public.feedback set delivery_status = 'pending', next_attempt_at = now(), delivery_attempts = 0, last_error = null
  where id = p_id and delivery_status <> 'sent';
  if not found then raise exception 'not_retryable'; end if;
end $fn$;

revoke execute on function public.feedback_claim_for_delivery(int, bigint), public.feedback_mark_delivery(bigint, boolean, text, boolean, text, boolean),
  public.clean_text(text, int, boolean) from public, anon, authenticated;
grant execute on function public.feedback_claim_for_delivery(int, bigint), public.feedback_mark_delivery(bigint, boolean, text, boolean, text, boolean) to service_role;
grant execute on function public.submit_feedback_v2(text, text, text, text, jsonb, uuid, text, int), public.admin_update_feedback(bigint, text, text),
  public.admin_retry_feedback(bigint) to authenticated;
