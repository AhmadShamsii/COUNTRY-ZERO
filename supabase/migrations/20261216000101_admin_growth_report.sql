-- 101: weekly retention report and monthly growth review for the admin dashboard.
--
-- admin_growth_report(from, to, tz) compares a period with the period of the same length just before
-- it, for the same audience the dashboard uses (admins, test and automated accounts left out):
--   summary   players a day, new players, first-game win rate, next-day return (D1, closed windows only),
--             games and shares, for both periods
--   sources   new players per traffic source, this period vs the previous one
--   hardest   the rounds where most games were lost (clue, games that reached it, games lost there)
--   reports   open player reports about clues, most reported first
create or replace function public.admin_growth_report(p_from date, p_to date, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_len int; v_pfrom date; v_today date; v_res jsonb;
begin
  perform public.require_admin();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then raise exception 'range_invalid'; end if;
  v_len := p_to - p_from + 1;
  v_pfrom := p_from - v_len;
  v_today := (now() at time zone p_tz)::date;

  with aud as (select * from public.admin_audience() where excluded is null),
  att as (
    select t.id, t.user_id, t.status, t.challenge_id, (t.started_at at time zone p_tz)::date d
    from public.attempts t join aud a on a.user_id = t.user_id
    where t.started_at >= (v_pfrom::timestamp at time zone p_tz) - interval '1 day'),
  firsts as (
    select distinct on (t.user_id) t.user_id, t.status, (t.started_at at time zone p_tz)::date d
    from public.attempts t join aud a on a.user_id = t.user_id order by t.user_id, t.started_at),
  per as (select 'cur' p, p_from f, p_to t union all select 'prev', v_pfrom, p_from - 1),
  summ as (
    select per.p,
      round((select count(*)::numeric from (select distinct user_id, d from att where d between per.f and per.t) x) / v_len, 1) players_per_day,
      (select count(distinct user_id) from att where d between per.f and per.t) players,
      (select count(*) from att where d between per.f and per.t) games,
      (select count(*) from firsts where d between per.f and per.t) new_players,
      (select count(*) from firsts where d between per.f and per.t and status = 'won') first_won,
      (select count(*) from firsts where d between per.f and per.t and status in ('won', 'lost')) first_done,
      (select count(*) from firsts fi where fi.d between per.f and least(per.t, v_today - 2)) d1_n,
      (select count(*) from firsts fi where fi.d between per.f and least(per.t, v_today - 2)
         and exists (select 1 from att x where x.user_id = fi.user_id and x.d = fi.d + 1)) d1,
      (select count(*) from public.analytics_events e left join aud a on a.user_id = e.user_id
         where e.event = 'result_shared' and not e.automated and (e.user_id is null or a.user_id is not null)
           and e.created_at >= (per.f::timestamp at time zone p_tz) and e.created_at < ((per.t + 1)::timestamp at time zone p_tz)) shares
    from per),
  src as (
    select coalesce(s.src, 'direct') src,
      count(*) filter (where fi.d between p_from and p_to) cur,
      count(*) filter (where fi.d between v_pfrom and p_from - 1) prev
    from firsts fi left join public.admin_player_sources() s on s.user_id = fi.user_id
    where fi.d between v_pfrom and p_to group by 1),
  played as (
    select ar.attempt_id, ar.round_no, t.challenge_id, t.status,
      ar.round_no = max(ar.round_no) over (partition by ar.attempt_id) is_last
    from public.attempt_rounds ar join att t on t.id = ar.attempt_id
    where t.d between p_from and p_to),
  hard as (
    select qv.question_id, qv.statement, count(*) reached,
      count(*) filter (where pl.is_last and pl.status = 'lost') lost_here
    from played pl
    join public.challenge_rounds cr on cr.challenge_id = pl.challenge_id and cr.round_no = pl.round_no
    join public.question_versions qv on qv.id = cr.question_version_id
    group by 1, 2),
  rep as (
    select r.question_id, max(qv.statement) statement, count(*) n, max(r.created_at) latest
    from public.question_reports r left join public.question_versions qv on qv.id = r.question_version_id
    where r.status in ('pending_review', 'needs_investigation') group by 1)
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'prev_from', v_pfrom, 'prev_to', p_from - 1,
    'summary', (select jsonb_object_agg(p, to_jsonb(s) - 'p') from summ s),
    'sources', (select coalesce(jsonb_agg(to_jsonb(x) order by x.cur desc, x.prev desc, x.src), '[]') from src x),
    'hardest', (select coalesce(jsonb_agg(to_jsonb(h) - 'question_id' || jsonb_build_object('question_id', h.question_id) order by h.lost_here desc, h.reached desc), '[]')
                from (select * from hard where lost_here > 0 order by lost_here desc, reached desc limit 10) h),
    'reports', (select coalesce(jsonb_agg(to_jsonb(r) order by r.n desc, r.latest desc), '[]') from (select * from rep order by n desc, latest desc limit 10) r)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_growth_report(date, date, text) from public, anon;
grant execute on function public.admin_growth_report(date, date, text) to authenticated;
