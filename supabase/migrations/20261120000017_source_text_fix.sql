-- Country Zero: fix page-text extraction for the source checker (2026-11-20).
-- The previous pattern removed everything between the first <script> and the last </script> of a page (PostgreSQL
-- gives a whole pattern the greediness of its first quantifier), so most real pages were reduced to a few words and
-- every country was reported "not named". Each block is now removed on its own, comments too.

create or replace function public.html_to_plain(p_html text) returns text
language sql immutable as $fn$
  select public.normalize_quote(regexp_replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(
      regexp_replace(
        regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(left(coalesce(p_html, ''), 3000000)),
          '<!--.*?-->', ' ', 'g'),
          '<script.*?</script>', ' ', 'g'),
          '<style.*?</style>', ' ', 'g'),
          '<noscript.*?</noscript>', ' ', 'g'),
        '<[^>]+>', ' ', 'g'),
      '&amp;', '&'), '&nbsp;', ' '), '&quot;', ' '), '&#39;', ' '), '&#8217;', ' '), '&rsquo;', ' '), '&ndash;', ' '), '&#160;', ' '), '&#x27;', ' '),
    '&#?[a-z0-9]+;', ' ', 'g'))
$fn$;

-- Pages read with the old extraction are read again, and the sources they judged are checked again.
delete from public.source_page_cache;
do $$ begin
  perform set_config('cz.source_check', 'on', true);
  update public.question_evidence set check_result = 'not_checked', checked_at = null, notes = ''
  where role = 'verification' and check_result in ('found', 'not_found', 'unreachable') and deleted_at is null
    and question_id in (select id from public.questions where status::text in ('researching', 'needs_evidence', 'needs_clarification', 'verification_failed'));
  perform set_config('cz.source_check', '', true);
end $$;
