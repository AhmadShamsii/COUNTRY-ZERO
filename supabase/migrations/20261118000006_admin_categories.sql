-- Category management through a checked admin RPC (tables stay read-only for clients).
create or replace function public.admin_save_category(p_id text, p_name text, p_names jsonb default '{}')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  if p_id is null or p_id !~ '^[a-z0-9_]{2,40}$' then raise exception 'category_id_invalid'; end if;
  if coalesce(trim(p_name), '') = '' or char_length(p_name) > 60 then raise exception 'category_name_invalid'; end if;
  if jsonb_typeof(coalesce(p_names, '{}')) <> 'object' then raise exception 'category_names_invalid'; end if;
  insert into public.question_categories (id, name, names) values (p_id, trim(p_name), coalesce(p_names, '{}'))
  on conflict (id) do update set name = excluded.name, names = excluded.names;
end $$;
revoke execute on function public.admin_save_category(text, text, jsonb) from public, anon;
grant execute on function public.admin_save_category(text, text, jsonb) to authenticated;
