-- 2026-11-26: Ahmad's rule. Research must not create "named list" questions that spell out the
-- 5 or 6 places, people or things ("Eliminate the countries home to A, B, C, D and E").
-- Questions must be generic. research_load rejects these as question_type_not_wanted.
CREATE OR REPLACE FUNCTION public.research_banned_type(p_statement text, p_definition text)
 RETURNS boolean LANGUAGE sql IMMUTABLE AS $function$
  select coalesce(p_statement, '') ~* '(unesco|world heritage|intangible heritage|submarine|undersea cable)'
      or coalesce(p_definition, '') ~* 'convention on migratory species'
      or coalesce(p_statement, '') ~* '(\mm49\M|un statistics standard|eurovision|public holiday|national holiday|bank holiday)'
      or coalesce(p_statement, '') ~* '\mbetween\M[^.]*\d[^.]*\mand\M[^.]*\d'
      or coalesce(p_statement, '') ~* '\d[\d,.]*\s*(%|percent)?\s*(to|–|-)\s*\d'
      or coalesce(p_statement, '') ~* '\m(since|before|after|until|prior to)\s+(the\s+)?(1[0-9]|20)[0-9]{2}'
      or regexp_replace(coalesce(p_statement, ''), '(\d),(\d)', '\1\2', 'g') ~* ',[^,]+,[^,]*\m(and|or)\M'
      or coalesce(p_statement, '') ~* '\m(these|the following)\M'
      or coalesce(p_definition, '') ~* 'one of these'
$function$;
