-- Admin Challenges page: games played per challenge (admins' own games excluded).
-- Admin-only (require_admin); never callable by anon or the public role.
create or replace function public.admin_challenge_plays()
returns table (challenge_id uuid, plays bigint, finished bigint, players bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return query
    select a.challenge_id, count(*)::bigint, count(*) filter (where a.status <> 'in_progress')::bigint, count(distinct a.user_id)::bigint
    from public.attempts a
    where not exists (select 1 from public.user_roles r where r.user_id = a.user_id and r.role = 'admin')
    group by a.challenge_id;
end;
$fn$;
revoke all on function public.admin_challenge_plays() from public, anon;
grant execute on function public.admin_challenge_plays() to authenticated;
