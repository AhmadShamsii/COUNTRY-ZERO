-- 096: fix for 095. The cohort query did not carry started_at, so admin_retention failed
-- ("column started_at does not exist") and the dashboard showed "Something went wrong" above the reminder cards.
do $m$
declare
  d text := pg_get_functiondef('public.admin_retention(date,date,text)'::regprocedure);
  o text := 'select f.user_id, f.status, f.d, a.kind,';
  n text := 'select f.user_id, f.status, f.started_at, f.d, a.kind,';
begin
  if position(n in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception '096: admin_retention cohort select not found'; end if;
  execute replace(d, o, n);
end $m$;
