-- 103 (Ahmad 2026-12-17): the Player Reports badge counts reports the admin has not answered yet. A report stops
-- counting once the admin messages the player or marks it Needs investigation, Accept or Reject.
create or replace function public.admin_inbox_counts()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'reports', (select count(*) from public.question_reports where status = 'pending_review' and messaged_at is null),
    'feedback', (select count(*) from public.feedback where review_status = 'new'));
end $fn$;
revoke all on function public.admin_inbox_counts() from public, anon;
grant execute on function public.admin_inbox_counts() to authenticated;
