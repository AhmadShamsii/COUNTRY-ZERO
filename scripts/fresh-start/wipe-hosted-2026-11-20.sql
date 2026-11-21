-- Fresh start requested by Ahmad on 2026-11-20 (no backup kept, by his choice).
-- Removes every question, challenge, schedule, game, player account and analytics row.
-- Keeps: countries and map data, country facts and sources, game_config, categories (replaced by migration 14),
-- the admin account (admin@test.com) with its role and profile, and the feedback inbox.
begin;
truncate table
  public.attempt_rounds, public.attempts, public.player_state, public.guest_claims,
  public.question_reports, public.schedule_slots, public.schedule_days, public.generation_runs,
  public.challenge_rounds, public.challenges,
  public.discovery_job_items, public.discovery_jobs,
  public.question_events, public.question_evidence, public.question_versions, public.questions, public.question_topics,
  public.analytics_events, public.rate_limits
  restart identity;
delete from auth.users where email is distinct from 'admin@test.com';
do $$ begin
  if (select count(*) from auth.users) <> 1 then raise exception 'expected only the admin account to remain'; end if;
  if not exists (select 1 from public.user_roles r join auth.users u on u.id = r.user_id where u.email = 'admin@test.com' and r.role = 'admin') then
    raise exception 'admin role missing'; end if;
  if (select count(*) from public.countries) <> 262 then raise exception 'country registry changed'; end if;
end $$;
commit;
