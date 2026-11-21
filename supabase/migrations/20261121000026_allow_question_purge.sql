-- Country Zero: let permanent question deletion remove the question's versions (2026-11-21).
-- question_versions stay immutable so challenge history never changes. The one exception: an admin may remove a
-- version that no challenge ever used (admin_delete_questions, which also refuses questions used in challenges).
-- Updates are still always refused.
create or replace function public.forbid_mutation()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op <> 'UPDATE' and tg_table_name = 'question_versions' and public.is_admin()
     and not exists (select 1 from public.challenge_rounds r where r.question_version_id = old.id) then
    return old;
  end if;
  raise exception 'immutable_record' using errcode = '42501';
end $$;
