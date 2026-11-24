-- Launch hardening: the research_* helpers used to build question batches are back-office tools.
-- Players (anon/authenticated) must not read or write their tables or call their functions.
-- SECURITY DEFINER admin functions and pg_cron keep working because they run as the owner.
do $$
declare r record;
begin
  for r in select c.oid::regclass as t, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname like 'research%' and c.relkind in ('r', 'v', 'm', 'p') loop
    if r.relkind in ('r', 'p') then execute format('alter table %s enable row level security', r.t); end if;
    if r.relkind = 'v' then execute format('alter view %s set (security_invoker = true)', r.t); end if;
    execute format('revoke all on %s from public, anon, authenticated', r.t);
  end loop;
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'research%' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
  end loop;
end $$;
