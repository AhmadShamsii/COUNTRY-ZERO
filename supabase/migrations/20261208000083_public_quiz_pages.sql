-- Public data for the crawlable /quiz/<slug> pages (Cloudflare Pages Functions).
--
-- Each published question becomes a "Which countries ...?" answer page that search engines can
-- index ("countries that border Libya", "countries that use the dinar", ...). Only the clue, its
-- matching countries, the fun fact and the source are returned; never a hidden country.
--
-- Fairness: a question used in a daily puzzle from the last 7 days (still playable in the archive),
-- today, or any scheduled future day is left out, so googling a live daily clue does not land on its
-- answer page. It reappears once the day has left the archive.
--
-- STABLE + no arguments, so PostgREST serves it on GET and Cloudflare can cache the response.
create or replace function public.public_quiz_pages()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with live as (
    select distinct qv.question_id
    from public.schedule_slots ss
    join public.challenge_rounds cr on cr.challenge_id = ss.challenge_id
    join public.question_versions qv on qv.id = cr.question_version_id
    where ss.schedule_date >= current_date - 7
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      's', q.statement,
      'c', coalesce(cat.name, ''),
      'n', (select coalesce(jsonb_agg(c.name order by c.name), '[]'::jsonb)
            from public.countries c where c.id = any (q.explicit_country_ids)),
      'f', (select coalesce(jsonb_agg(lower(c.iso2) order by c.name), '[]'::jsonb)
            from public.countries c where c.id = any (q.explicit_country_ids)),
      'x', q.explanation,
      'd', q.definition,
      'sn', q.source_name,
      'su', q.source_url
    ) order by q.created_at, q.id), '[]'::jsonb)
  from public.questions q
  left join public.question_categories cat on cat.id = q.category_id
  where q.status = 'published'
    and not coalesce(q.is_fixture, false)
    and not coalesce(q.is_disputed, false)
    and coalesce(cardinality(q.uncertain_country_ids), 0) = 0
    and cardinality(q.explicit_country_ids) between 2 and 60
    and q.id not in (select question_id from live);
$$;
grant execute on function public.public_quiz_pages() to anon, authenticated;
