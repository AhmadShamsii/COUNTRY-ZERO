-- Follow-up 2026-12 (Ahmad): the next day's puzzle is generated automatically a day ahead when nothing is scheduled.
-- scripts/auto-daily.ts (run by .github/workflows/daily-puzzle.yml) reads the generator pool with
-- generator_pool_internal(), generates a fresh puzzle for the due mode and continent, saves it through
-- save_challenge_internal (which re-checks every rule) and schedules it with auto_schedule_internal().
-- Players still never wait: ensure_daily keeps its fallback pick when a day is still empty.
-- Idempotent.

create or replace function public.generator_pool_internal()
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'versionId', v.id, 'questionId', v.question_id, 'statement', v.statement, 'category', v.category_id, 'group', coalesce(c.group_id, v.category_id),
      'difficulty', v.difficulty, 'family', v.family, 'leakageRisk', v.leakage_risk, 'sourceQuality', v.source_quality,
      'interest', q.interest, 'worldEligible', q.world_eligible, 'continents', to_jsonb(q.eligible_continents),
      'finalWorld', q.final_world, 'worldOnly', q.world_only, 'finalContinents', to_jsonb(q.final_continents),
      'matching', to_jsonb(v.matching_country_ids), 'unknown', to_jsonb(v.unknown_country_ids),
      'borderline', to_jsonb(public.question_borderline(v.id)),
      'usage', (select count(*) from public.challenge_rounds cr join public.question_versions v2 on v2.id = cr.question_version_id where v2.question_id = v.question_id),
      'reports', (select count(*) from public.question_reports r where r.question_id = v.question_id and r.status in ('pending_review', 'needs_investigation'))))
    from public.question_versions v join public.questions q on q.id = v.question_id
    left join public.question_categories c on c.id = v.category_id
    left join public.question_category_groups g on g.id = c.group_id
    where q.status::text = 'published' and v.version = q.current_version and q.freshness_status <> 'outdated'
      and coalesce(c.enabled, true) and coalesce(g.enabled, true)), '[]');
end $function$;
revoke all on function public.generator_pool_internal() from public, anon, authenticated;

create or replace function public.admin_generator_pool()
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.require_admin();
  return public.generator_pool_internal();
end $function$;

-- Dates (UTC) from tomorrow to the day after that have no puzzle yet, with what is due. The earliest time zone (UTC+14)
-- starts a UTC date 10 hours early, so two days ahead keeps every player a full day ahead.
create or replace function public.auto_daily_needed()
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('date', d, 'due', public.daily_due(d)) order by d), '[]')
  from (select ((now() at time zone 'utc')::date + k) d from generate_series(1, 2) k) x
  where not exists (select 1 from public.schedule_slots s where s.schedule_date = x.d)
    and coalesce((select status::text from public.schedule_days where schedule_date = x.d), 'draft') <> 'published'
$function$;
revoke all on function public.auto_daily_needed() from public, anon, authenticated;

-- Hidden countries used in the last 30 days (the generator avoids repeating them).
create or replace function public.auto_daily_recent_hidden()
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(c.hidden_country_id order by s.schedule_date desc), '[]')
  from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
  where s.schedule_date >= (now() at time zone 'utc')::date - 30
$function$;
revoke all on function public.auto_daily_recent_hidden() from public, anon, authenticated;

-- Schedules a just-generated puzzle on an empty draft day. The day stays a draft so the admin can still change it;
-- ensure_daily publishes it when the day starts.
create or replace function public.auto_schedule_internal(p_date date, p_challenge uuid)
 returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  perform pg_advisory_xact_lock(hashtext('ensure_daily:' || p_date));
  if exists (select 1 from public.schedule_slots where schedule_date = p_date)
     or coalesce((select status::text from public.schedule_days where schedule_date = p_date), 'draft') = 'published' then
    return false;
  end if;
  perform public.set_schedule_internal(p_date, array[p_challenge], 'Generated automatically a day ahead (nothing was scheduled)', null);
  return true;
end $function$;
revoke all on function public.auto_schedule_internal(date, uuid) from public, anon, authenticated;
