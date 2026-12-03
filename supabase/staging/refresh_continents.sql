-- Staging only (2026-12-03, Ahmad): puzzles of the same continent kept the same questions, above all the same final.
-- The generator now prefers unused finals and new questions; the stg4- Continents puzzles in puzzles.sql replace every
-- older Continents puzzle nobody has played (archived, removed from days not published yet, and swapped on published
-- days). Played ones stay for their players' history. Runs after puzzles.sql. Idempotent.
create temporary table cont_old on commit drop as
select c.id from public.challenges c
where c.mode = 'continent' and c.retired_at is null and c.status <> 'archived' and c.seed not like 'stg4-%'
  and not exists (select 1 from public.attempts a where a.challenge_id = c.id)
  and exists (select 1 from public.challenges n where n.seed like 'stg4-%' and n.continent = c.continent);

delete from public.schedule_slots s using public.schedule_days d
where d.schedule_date = s.schedule_date and d.status <> 'published' and s.challenge_id in (select id from cont_old);
update public.challenges set status = 'archived' where id in (select id from cont_old);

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
    order by c2.seed like 'stg4-%' desc, c2.created_at, c2.seed limit 1;
    if v_new is not null then
      update public.schedule_slots set challenge_id = v_new where schedule_date = r.schedule_date and slot = r.slot;
      update public.challenges set status = 'published', published_at = coalesce(published_at, now()) where id = v_new;
    end if;
  end loop;
end $$;
