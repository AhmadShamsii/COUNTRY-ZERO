-- Let admins schedule a challenge again on a new date.
-- schedule_slots.challenge_id stays unique (players' attempts, share links and stats are keyed by challenge),
-- so a repeat is a copy of the challenge (same rounds) that points back to the original via reused_from.
alter table public.challenges add column if not exists reused_from uuid references public.challenges (id);
create index if not exists challenges_reused_from_idx on public.challenges (reused_from) where reused_from is not null;

create or replace function public.admin_set_schedule(p_date date, p_challenge_ids uuid[], p_notes text default '')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day public.schedule_days;
  v_roots uuid[] := '{}';
  v_ids uuid[] := '{}';
  v_root uuid;
  v_id uuid;
  i int;
begin
  perform public.require_admin();
  if cardinality(p_challenge_ids) > 3 then raise exception 'max_three_challenges'; end if;
  select * into v_day from public.schedule_days where schedule_date = p_date for update;
  if v_day.status = 'published' then raise exception 'schedule_published'; end if;
  if exists (select 1 from unnest(p_challenge_ids) x left join public.challenges c on c.id = x where c.id is null or c.status = 'archived') then
    raise exception 'challenge_invalid';
  end if;
  -- Work with originals: a copy counts as its original.
  select coalesce(array_agg(coalesce(c.reused_from, c.id) order by x.n), '{}') into v_roots
  from unnest(p_challenge_ids) with ordinality x(id, n) join public.challenges c on c.id = x.id;
  if (select count(distinct x) from unnest(v_roots) x) <> cardinality(v_roots) then raise exception 'duplicate_challenge'; end if;

  for i in 1..coalesce(cardinality(v_roots), 0) loop
    v_root := v_roots[i];
    v_id := null;
    -- 1. Already on this date (the original or one of its copies): keep it.
    select s.challenge_id into v_id from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
    where s.schedule_date = p_date and coalesce(c.reused_from, c.id) = v_root limit 1;
    -- 2. The original itself is free.
    if v_id is null and not exists (select 1 from public.schedule_slots s where s.challenge_id = v_root) then v_id := v_root; end if;
    -- 3. A spare copy left over from an earlier draft.
    if v_id is null then
      select c.id into v_id from public.challenges c
      where c.reused_from = v_root and c.status <> 'archived'
        and not exists (select 1 from public.schedule_slots s where s.challenge_id = c.id)
      order by c.created_at limit 1;
    end if;
    -- 4. Make a new copy with the same rounds.
    if v_id is null then
      insert into public.challenges (mode, continent, hidden_country_id, initial_country_ids, round_count, status, seed, generator_version, score, report, created_by, reused_from)
      select mode, continent, hidden_country_id, initial_country_ids, round_count, 'validated', seed, generator_version, score, report, auth.uid(), id
      from public.challenges where id = v_root
      returning id into v_id;
      insert into public.challenge_rounds (challenge_id, round_no, question_version_id, active_before, eliminated_ids)
      select v_id, round_no, question_version_id, active_before, eliminated_ids from public.challenge_rounds where challenge_id = v_root;
    end if;
    v_ids := v_ids || v_id;
  end loop;

  insert into public.schedule_days (schedule_date, notes) values (p_date, coalesce(p_notes, ''))
  on conflict (schedule_date) do update set notes = excluded.notes, updated_at = now();
  delete from public.schedule_slots where schedule_date = p_date;
  for i in 1..coalesce(cardinality(v_ids), 0) loop
    insert into public.schedule_slots (schedule_date, slot, challenge_id) values (p_date, i, v_ids[i]);
  end loop;
end $$;

revoke all on function public.admin_set_schedule(date, uuid[], text) from public, anon;
grant execute on function public.admin_set_schedule(date, uuid[], text) to authenticated;
