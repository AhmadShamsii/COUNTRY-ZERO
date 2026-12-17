-- 102 (Ahmad 2026-12-17): one-way "Message from admin" to the player who sent a question report, and the counts
-- behind the badge on the admin "Player Reports" tab.
-- * Accept / Reject / Needs investigation stay silent: the player only ever sees a message the admin writes.
-- * The message lands in the player's bell (kind admin_message). Players cannot reply to it.
-- * The last message sent is kept on the report (admin_message, messaged_at) so the admin page can show it.
-- Idempotent: safe to run twice.

alter table public.question_reports add column if not exists admin_message text;
alter table public.question_reports add column if not exists messaged_at timestamptz;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('friend_result', 'recruit', 'badge', 'freeze_saved', 'weekly_place', 'supporter', 'admin_message'));

create or replace function public.admin_message_reporter(p_id bigint, p_message text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_msg text := trim(coalesce(p_message, ''));
  v_user uuid;
  v_statement text;
begin
  perform public.require_admin();
  if char_length(v_msg) < 1 or char_length(v_msg) > 500 then raise exception 'message_invalid'; end if;
  select r.reporter_id, qv.statement into v_user, v_statement
  from public.question_reports r left join public.question_versions qv on qv.id = r.question_version_id
  where r.id = p_id;
  if not found then raise exception 'not_found'; end if;
  if v_user is null then raise exception 'reporter_gone'; end if;
  perform public.notify(v_user, 'admin_message', jsonb_build_object('message', v_msg, 'report_id', p_id, 'statement', v_statement), false);
  update public.question_reports set admin_message = v_msg, messaged_at = now() where id = p_id;
end $fn$;
revoke all on function public.admin_message_reporter(bigint, text) from public, anon;
grant execute on function public.admin_message_reporter(bigint, text) to authenticated;

-- Pending question reports and new feedback, for the badge on the admin tab.
create or replace function public.admin_inbox_counts()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'reports', (select count(*) from public.question_reports where status = 'pending_review'),
    'feedback', (select count(*) from public.feedback where review_status = 'new'));
end $fn$;
revoke all on function public.admin_inbox_counts() from public, anon;
grant execute on function public.admin_inbox_counts() to authenticated;

-- Same list as before, plus the message sent to the player and whether they can still receive one.
create or replace function public.admin_list_question_reports(p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'status', r.status, 'created_at', r.created_at, 'reviewed_at', r.reviewed_at,
      'question_id', r.question_id, 'question_version_id', r.question_version_id, 'version', qv.version,
      'statement', qv.statement, 'question_status', q.status, 'round_no', r.round_no, 'challenge_id', r.challenge_id,
      'suggested_country_ids', to_jsonb(r.suggested_country_ids), 'explanation', r.explanation,
      'supporting_source_url', r.supporting_source_url, 'admin_notes', r.admin_notes,
      'reporter', coalesce(p.display_name, '—'), 'reporter_is_guest', r.reporter_is_guest,
      'can_message', r.reporter_id is not null, 'admin_message', r.admin_message, 'messaged_at', r.messaged_at)
      order by r.created_at desc)
    from public.question_reports r
    join public.questions q on q.id = r.question_id
    left join public.question_versions qv on qv.id = r.question_version_id
    left join public.profiles p on p.user_id = r.reporter_id
    where p_status is null or r.status = p_status), '[]');
end $fn$;
