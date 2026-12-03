-- Staging only (applied by .github/workflows/staging-db.yml on every run, never on live): staging admin accounts.
insert into public.user_roles (user_id, role)
select u.id, 'admin' from auth.users u where u.id in ('4a307b9f-4cd8-4831-9823-2b46a8ce9098')
on conflict do nothing;
