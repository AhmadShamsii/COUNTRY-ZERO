-- Home page for a visitor without a session yet (Ahmad 2026-12-03): show today's puzzle ("#1 · Americas & Oceania ·
-- Thursday") before they press Play. Only the puzzle number and which continent is due; nothing about the answer.
-- p_date is the visitor's local date, clamped to one day around the server's date. Idempotent.
create or replace function public.public_today(p_date date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('date', d, 'puzzle_no', public.puzzle_number(d), 'due', public.daily_due(d))
  from (select greatest(current_date - 1, least(current_date + 1, coalesce(p_date, current_date))) as d) x
$$;
grant execute on function public.public_today(date) to anon, authenticated;
