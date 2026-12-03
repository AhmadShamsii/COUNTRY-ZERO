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
