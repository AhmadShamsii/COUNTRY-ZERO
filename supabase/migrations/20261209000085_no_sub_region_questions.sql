-- Ahmad 2026-12-09: no questions scoped to a sub-region of a continent ("in North Africa", "in Eastern Europe",
-- "in Southeast Asia", "in the Caribbean", "in North and Central America" ...). Where such a region ends is
-- disputed, so only questions that apply to a whole continent (or the world) stay. South America, North America
-- and Oceania count as continents and stay. Groups with a fixed member list (ECOWAS, the Nordic Council, the
-- Baltic states ...) and seas or mountain ranges are not sub-region scopes and stay too.
--  * statement_names_sub_region() spots such statements; research_banned_type() now refuses them for new research.
--  * Published sub-region questions are suspended (not deleted), so played puzzles and player history keep working.
--  * Puzzles nobody has played yet that use one are taken off the schedule (future days only) and retired, so the
--    generator rebuilds those days from whole-continent questions.
-- Idempotent.

create or replace function public.statement_names_sub_region(p_statement text)
returns boolean language sql immutable as $fn$
  -- "South Africa" is a country, not a region, so it is masked first.
  select regexp_replace(coalesce(p_statement, ''), '\msouth\s+africa', 'ZA', 'gi') ~* (
      '\m(north|south|east|west|central|northern|southern|eastern|western|south-?east|south-?eastern|north-?east|north-?eastern|south-?west|south-?western|north-?west|north-?western)(\s+and\s+(north|south|east|west|central))?\s+(africa|europe|asia)\M'
    || '|\m(north|south)\s+and\s+central\s+america\M|\min\s+central\s+america\M|\mlatin\s+america\M'
    || '|\min\s+the\s+caribbean\M(?!\s+(sea|community))|\mof\s+the\s+caribbean\M(?!\s+(sea|community))'
    || '|\mmiddle\s+east|\msub-?saharan|\mhorn\s+of\s+africa|\mbalkans\M|\mscandinavia\M|\mindochina\M|\mthe\s+levant\M')
$fn$;

create or replace function public.research_banned_type(p_statement text, p_definition text)
returns boolean language sql immutable as $function$
  select coalesce(p_statement, '') ~* '(unesco|world heritage|intangible heritage|submarine|undersea cable)'
      or coalesce(p_definition, '') ~* 'convention on migratory species'
      or coalesce(p_statement, '') ~* '(\mm49\M|un statistics standard|eurovision|public holiday|national holiday|bank holiday)'
      or coalesce(p_statement, '') ~* '\mbetween\M[^.]*\d[^.]*\mand\M[^.]*\d'
      or coalesce(p_statement, '') ~* '\d[\d,.]*\s*(%|percent)?\s*(to|–|-)\s*\d'
      or coalesce(p_statement, '') ~* '\m(since|before|after|until|prior to)\s+(the\s+)?(1[0-9]|20)[0-9]{2}'
      -- 2026-11-26 (Ahmad): no "named list" questions that spell out the 5 or 6 places, people or things
      -- ("Eliminate the countries home to A, B, C, D and E"). Questions must be generic.
      or regexp_replace(coalesce(p_statement, ''), '(\d),(\d)', '\1\2', 'g') ~* ',[^,]+,[^,]*\m(and|or)\M'
      or coalesce(p_statement, '') ~* '\m(these|the following)\M'
      or coalesce(p_definition, '') ~* 'one of these'
      -- 2026-12-09 (Ahmad): no questions scoped to a sub-region of a continent.
      or public.statement_names_sub_region(p_statement)
$function$;

create temporary table subreg_removed on commit drop as
select q.id from public.questions q
where q.status::text = 'published' and public.statement_names_sub_region(q.statement);

update public.questions q
set status = 'suspended'::public.question_status,
    removed_reason = 'Ahmad 2026-12-09: scoped to a sub-region of a continent',
    removed_by = null, removed_at = now(), updated_at = now()
from subreg_removed r where r.id = q.id;

insert into public.question_events (question_id, action, details)
select id, 'suspended', jsonb_build_object('reason', 'sub-region of a continent') from subreg_removed;

-- Puzzles that use any sub-region question and that nobody has played.
create temporary table subreg_puzzles on commit drop as
select c.id from public.challenges c
where c.retired_at is null
  and exists (select 1 from public.challenge_rounds r join public.question_versions v on v.id = r.question_version_id
              join public.questions q on q.id = v.question_id
              where r.challenge_id = c.id and public.statement_names_sub_region(q.statement))
  and not exists (select 1 from public.attempts a where a.challenge_id = c.id)
  and not exists (select 1 from public.schedule_slots s where s.challenge_id = c.id and s.schedule_date <= current_date + 1);

delete from public.schedule_slots s using subreg_puzzles p where s.challenge_id = p.id and s.schedule_date > current_date + 1;
update public.schedule_days d set status = 'draft'
where d.schedule_date > current_date + 1 and d.status::text = 'published'
  and not exists (select 1 from public.schedule_slots s where s.schedule_date = d.schedule_date);
update public.challenges c set retired_at = now() from subreg_puzzles p where p.id = c.id;
