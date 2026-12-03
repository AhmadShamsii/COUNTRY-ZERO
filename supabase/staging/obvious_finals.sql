-- Staging only (2026-12-03, Ahmad): puzzles whose last round made the hidden country obvious (the only one from its
-- area, for example five Oceania countries and one South American one) are taken out. A puzzle nobody has played is
-- archived and removed from any day that is not published yet; a played one stays for its players' history.
-- The regenerated starter puzzles (stg2-) in puzzles.sql replace them. Idempotent.
create temporary table obv on commit drop as
select c.id from public.challenges c
join lateral (select r.active_before from public.challenge_rounds r where r.challenge_id = c.id order by r.round_no desc limit 1) f on true
join public.countries h on h.id = c.hidden_country_id
where c.retired_at is null and c.status <> 'archived'
  and (case when c.mode = 'world' then h.continent::text else h.area end) is not null
  and not exists (select 1 from unnest(f.active_before) x join public.countries o on o.id = x
                  where x <> c.hidden_country_id
                    and (case when c.mode = 'world' then o.continent::text else o.area end) = (case when c.mode = 'world' then h.continent::text else h.area end))
  and not exists (select 1 from public.attempts a where a.challenge_id = c.id);

delete from public.schedule_slots s using public.schedule_days d
where d.schedule_date = s.schedule_date and d.status <> 'published' and s.challenge_id in (select id from obv);
update public.challenges set status = 'archived' where id in (select id from obv);

-- A day that is already published but still points at a removed, unplayed puzzle gets a valid puzzle of the same
-- mode and continent (the newest one not scheduled anywhere).
do $$
declare r record; v_new uuid;
begin
  for r in select s.schedule_date, s.slot, c.id, c.mode, c.continent from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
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
