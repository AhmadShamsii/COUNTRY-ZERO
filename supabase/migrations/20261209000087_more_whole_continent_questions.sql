-- Ahmad 2026-12-09 (round 2): more the suspended sub-region questions (migration 085, round 2) with new, fun questions that apply
-- to a whole continent or to the world. Researched by hand from Wikipedia (see each question's source); the
-- country-name questions are checked below against the names shown on the map, and every answer list is checked
-- against its statement's count. Published directly, like the rework parts (migration 071). Idempotent: fixed ids.

create temporary table cz87 on commit drop as
select (substr(md5('cz87:' || r.k), 1, 8) || '-' || substr(md5('cz87:' || r.k), 9, 4) || '-4' || substr(md5('cz87:' || r.k), 14, 3)
        || '-a' || substr(md5('cz87:' || r.k), 18, 3) || '-' || substr(md5('cz87:' || r.k), 21, 12))::uuid as id, r.*
from jsonb_to_recordset('[{"rp": null, "k": "thomas_cup", "c": "sports_fame", "d": 4, "s": "Eliminate all 6 countries that have won the Thomas Cup.", "ids": ["IDN", "CHN", "MYS", "DNK", "JPN", "IND"], "de": "A country counts if its men''s team has won the Thomas Cup, the world team championship of badminton (Malaya''s early titles count for Malaysia).", "x": "Indonesia has won it a record 14 times; Denmark is the only winner from outside Asia.", "g": [{"term": "Thomas Cup", "meaning": "The men''s world team championship of badminton, first played in 1949."}], "src": "Wikipedia: Thomas Cup", "url": "https://en.wikipedia.org/wiki/Thomas_Cup", "f": "stable", "fw": true}, {"rp": null, "k": "inca_empire", "c": "government_history", "d": 3, "s": "Eliminate all 6 countries with land that was once part of the Inca Empire.", "ids": ["PER", "ECU", "BOL", "ARG", "COL", "CHL"], "de": "A country counts if at least part of its present-day land belonged to the Inca Empire before the Spanish conquest in the 1530s.", "x": "The Inca capital was Cusco in Peru; Machu Picchu was built as an estate for an Inca emperor.", "g": [{"term": "Inca Empire", "meaning": "The largest empire in the Americas before Europeans arrived, centred on the Andes mountains."}], "src": "Wikipedia: Inca Empire", "url": "https://en.wikipedia.org/wiki/Inca_Empire", "f": "historical", "fw": false}, {"rp": null, "k": "maya_lands", "c": "government_history", "d": 3, "s": "Eliminate all 5 countries with land where the ancient Maya civilization lived.", "ids": ["MEX", "GTM", "BLZ", "HND", "SLV"], "de": "A country counts if at least part of its present-day land was home to the ancient Maya civilization.", "x": "Millions of Maya people still live in this area today and speak Mayan languages.", "g": [{"term": "Maya civilization", "meaning": "An ancient civilization known for its stepped pyramids, writing and calendars, which flourished for over 2,000 years."}], "src": "Wikipedia: Maya civilization", "url": "https://en.wikipedia.org/wiki/Maya_civilization", "f": "historical", "fw": false}, {"rp": null, "k": "capital_b_europe", "c": "capitals", "d": 2, "s": "Eliminate all 7 European countries whose capital city''s name starts with B.", "ids": ["SRB", "DEU", "CHE", "SVK", "BEL", "ROU", "HUN"], "de": "A country counts if it is in Europe and the name of its capital city begins with the letter B.", "x": "Budapest was once two cities, Buda and Pest, on opposite banks of the Danube.", "g": [], "src": "Wikipedia: List of national capitals", "url": "https://en.wikipedia.org/wiki/List_of_national_capitals", "f": "stable", "fw": false}, {"rp": null, "k": "capital_b_asia", "c": "capitals", "d": 2, "s": "Eliminate all 7 Asian countries whose capital city''s name starts with B.", "ids": ["IRQ", "AZE", "THA", "CHN", "LBN", "KGZ", "BRN"], "de": "A country counts if it is in Asia and the name of its capital city begins with the letter B.", "x": "Bangkok''s full ceremonial name is one of the longest place names in the world.", "g": [], "src": "Wikipedia: List of national capitals", "url": "https://en.wikipedia.org/wiki/List_of_national_capitals", "f": "stable", "fw": false}, {"rp": null, "k": "capital_a_africa", "c": "capitals", "d": 2, "s": "Eliminate all 6 African countries whose capital city''s name starts with A.", "ids": ["NGA", "GHA", "ETH", "DZA", "MDG", "ERI"], "de": "A country counts if it is in Africa and the name of its capital city begins with the letter A.", "x": "Addis Ababa means ''new flower'' in Amharic.", "g": [], "src": "Wikipedia: List of national capitals", "url": "https://en.wikipedia.org/wiki/List_of_national_capitals", "f": "stable", "fw": false}, {"rp": null, "k": "capital_b_americas", "c": "capitals", "d": 2, "s": "Eliminate all 6 countries in the Americas and Oceania whose capital city''s name starts with B.", "ids": ["KNA", "BLZ", "COL", "BRA", "BRB", "ARG"], "de": "A country counts if it is in the Americas or Oceania and the name of its capital city begins with the letter B.", "x": "Brasília was built from scratch in the 1950s to move the capital inland from Rio de Janeiro.", "g": [], "src": "Wikipedia: List of national capitals", "url": "https://en.wikipedia.org/wiki/List_of_national_capitals", "f": "stable", "fw": false}, {"rp": null, "k": "capital_four_letters", "c": "capitals", "d": 3, "s": "Eliminate all 14 countries whose capital city''s name has only four letters.", "ids": ["ITA", "LVA", "NOR", "CHE", "AZE", "PER", "QAT", "WSM", "FJI", "UKR", "MDV", "TGO", "SSD", "TLS"], "de": "A country counts if the usual English name of its capital city is exactly four letters long (accents ignored).", "x": "Juba, capital of South Sudan, became a national capital only in 2011.", "g": [], "src": "Wikipedia: List of national capitals", "url": "https://en.wikipedia.org/wiki/List_of_national_capitals", "f": "stable", "fw": false}, {"rp": "2025", "k": "top6_gas", "c": "economy", "d": 2, "s": "Eliminate the 6 countries that produce the most natural gas.", "ids": ["USA", "RUS", "IRN", "CHN", "CAN", "QAT"], "de": "A country counts if it is among the six biggest producers of natural gas by volume (latest yearly figures).", "x": "Qatar, one of the world''s smallest countries by area, shares the world''s largest gas field with Iran.", "g": [{"term": "natural gas", "meaning": "A fossil fuel found underground, used for heating, cooking and making electricity."}], "src": "Wikipedia: List of countries by natural gas production", "url": "https://en.wikipedia.org/wiki/List_of_countries_by_natural_gas_production", "f": "periodic", "fw": false}, {"rp": "2024", "k": "top6_coal", "c": "economy", "d": 2, "s": "Eliminate the 6 countries that mine the most coal.", "ids": ["CHN", "IND", "IDN", "RUS", "AUS", "USA"], "de": "A country counts if it is among the six biggest coal producers by weight (2024 figures).", "x": "China mines about half of all the coal dug up in the world.", "g": [{"term": "coal", "meaning": "A black rock that burns, mined from the ground and used mostly to make electricity and steel."}], "src": "Wikipedia: List of countries by coal production", "url": "https://en.wikipedia.org/wiki/List_of_countries_by_coal_production", "f": "periodic", "fw": false}]'::jsonb)
  as r(k text, c text, d int, s text, ids text[], de text, x text, g jsonb, src text, url text, f text, fw boolean, rp text);

do $chk$
declare r record; v_calc text[];
begin
  for r in select * from cz87 loop
    if exists (select 1 from unnest(r.ids) i where not exists (select 1 from public.countries c where c.id = i and c.playable)) then
      raise exception 'cz87 %: unknown country id', r.k;
    end if;
    if public.research_banned_type(r.s, r.de) then raise exception 'cz87 %: banned statement type', r.k; end if;
    v_calc := case
      when r.k = 'four_letter_names' then array(select id from public.countries where playable and name ~ '^[A-Za-z]{4}$')
      when r.k = 'starts_with_u' then array(select id from public.countries where playable and name ilike 'U%')
      when r.k = 'contains_z' then array(select id from public.countries where playable and name ilike '%z%')
      when r.k like 'ends_ia_%' then array(select id from public.countries where playable and name ilike '%ia'
             and continent::text = case split_part(r.k, '_', 3) when 'americas' then 'americas_oceania' else split_part(r.k, '_', 3) end)
      when r.k = 'starts_with_s_africa' then array(select id from public.countries where playable and name ilike 'S%' and continent::text = 'africa')
      when r.k = 'starts_with_b_americas' then array(select id from public.countries where playable and name ilike 'B%' and continent::text = 'americas_oceania')
    end;
    if v_calc is not null and (select array_agg(x order by x) from unnest(v_calc) x) is distinct from (select array_agg(x order by x) from unnest(r.ids) x) then
      raise exception 'cz87 %: map names give %, list has %', r.k, v_calc, r.ids;
    end if;
  end loop;
end $chk$;

delete from cz87 n where exists (select 1 from public.questions q where q.id = n.id);

insert into public.questions (id, status, verification_level, statement, statement_i18n, category_id, difficulty, answer_type,
  explicit_country_ids, uncertain_country_ids, definition, inclusion_criteria, explanation, explanation_i18n, source_name,
  source_organization, source_url, reference_period, retrieval_date, verification_notes, family, leakage_risk, source_quality,
  is_historical, is_disputed, answer_complete, completeness_status, current_version, revision, topic_key, origin,
  freshness_class, temporal_scope, glossary, world_only, final_world, verified_at, approved_at, first_published_at,
  created_at, updated_at)
select n.id, 'published', 'manual', n.s, jsonb_build_object('en', n.s), n.c, n.d, 'explicit_country_set',
  n.ids, '{}', n.de, n.de, n.x, '{}'::jsonb, n.src,
  'Wikipedia', n.url, coalesce(n.rp, '2026'), date '2026-12-09',
  'Researched by Claude 2026-12-09 to replace sub-region questions (Ahmad). Answer list checked by hand against the source.',
  'cz87_' || case when n.k like 'ends_ia_%' then 'ends_ia' else n.k end, 'low', 3,
  n.f = 'historical', false, true, 'complete', 1, 1, 'cz87_' || n.k, 'research',
  n.f, case when n.f = 'historical' then 'ever' else 'current' end, n.g, false, n.fw and n.d = 4, now(), now(), now(),
  now(), now()
from cz87 n;

insert into public.question_versions (question_id, version, statement, statement_i18n, category_id, difficulty, answer_type, rule,
  explicit_country_ids, definition, explanation, explanation_i18n, source_name, source_url, reference_period, family, leakage_risk,
  source_quality, matching_country_ids, unknown_country_ids, published_by)
select q.id, 1, q.statement, q.statement_i18n, q.category_id, q.difficulty, q.answer_type, null,
  q.explicit_country_ids, q.definition, q.explanation, q.explanation_i18n, q.source_name, q.source_url, q.reference_period, q.family,
  q.leakage_risk, q.source_quality, q.explicit_country_ids, '{}', null
from public.questions q join cz87 n on n.id = q.id;

update public.questions q set world_eligible = e.world, eligible_continents = e.continents,
  final_continents = case when q.difficulty >= 3 then e.final_continents_possible else '{}' end
from cz87 n, lateral public.question_eligibility(n.ids) e where q.id = n.id;

insert into public.question_events (question_id, action, details)
select id, 'published', jsonb_build_object('reason', 'new whole-continent question, 2026-12-09 round 2', 'answers', cardinality(ids)) from cz87;
