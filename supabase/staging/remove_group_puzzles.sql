-- Staging only (2026-12-03, Ahmad): puzzles that use a suspended question (whole region or calling code, migration
-- 076) or, in World, end on a round easier than Expert are taken out. A puzzle nobody has played is archived and
-- removed from any day that is not published yet; a played one stays for its players' history. The regenerated
-- stg3- puzzles (puzzles.sql, world_puzzles.sql) replace them. Idempotent.
create temporary table grp_bad on commit drop as
select c.id from public.challenges c
where c.retired_at is null and c.status <> 'archived'
  and not exists (select 1 from public.attempts a where a.challenge_id = c.id)
  and (exists (select 1 from public.challenge_rounds r join public.question_versions v on v.id = r.question_version_id
               join public.questions q on q.id = v.question_id
               where r.challenge_id = c.id and q.removed_reason like 'Ahmad 2026-12-03: eliminates a whole region%')
       or (c.mode = 'world' and exists (
             select 1 from public.challenge_rounds r join public.question_versions v on v.id = r.question_version_id
             where r.challenge_id = c.id and r.round_no = (select max(round_no) from public.challenge_rounds x where x.challenge_id = c.id)
               and v.difficulty < 4)));

delete from public.schedule_slots s using public.schedule_days d
where d.schedule_date = s.schedule_date and d.status <> 'published' and s.challenge_id in (select id from grp_bad);
update public.challenges set status = 'archived' where id in (select id from grp_bad);

-- A published day that still points at a removed, unplayed puzzle gets a valid puzzle of the same mode and
-- continent (the newest one not scheduled anywhere).
do $$
declare r record; v_new uuid;
begin
  for r in select s.schedule_date, s.slot, c.mode, c.continent from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
           where c.status = 'archived' and c.retired_at is null and not exists (select 1 from public.attempts a where a.challenge_id = c.id)
  loop
    select c2.id into v_new from public.challenges c2
    where c2.reused_from is null and c2.status in ('validated', 'published') and c2.retired_at is null
      and c2.mode = r.mode and c2.continent is not distinct from r.continent
      and not exists (select 1 from public.schedule_slots x where x.challenge_id = c2.id)
    order by c2.created_at desc limit 1;
    if v_new is not null then
      update public.schedule_slots set challenge_id = v_new where schedule_date = r.schedule_date and slot = r.slot;
      update public.challenges set status = 'published', published_at = coalesce(published_at, now()) where id = v_new;
    end if;
  end loop;
end $$;
