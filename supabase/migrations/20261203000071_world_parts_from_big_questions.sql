-- Follow-up 2026-12 (Ahmad): use the suspended big questions for World by dividing them instead of researching new ones.
-- Each original with more than 35 answers (suspended as 'rework: split') is divided into World-only parts of 10 to 35
-- answers, each covering one or more whole Continents regions. The answers are exactly the original's verified answers in
-- those regions; nothing new is researched. Parts keep the original's family (never two in one puzzle), category,
-- difficulty, sources and explanations. A part whose answers equal an existing region part is skipped.
-- Idempotent: fixed ids, only created once.

create temporary table rw4_def (parent uuid, key text, regions text[], template text) on commit drop;
insert into rw4_def values
  ('6c75741e-6b42-40f7-98bb-81ab0d45643c', 'world_africa_americas_oceania', array['africa', 'americas_oceania']::text[], 'Eliminate all 44 landlocked countries in Africa, the Americas or Oceania.'),
  ('6c75741e-6b42-40f7-98bb-81ab0d45643c', 'world_asia_europe', array['asia', 'europe']::text[], 'Eliminate all 44 landlocked countries in Asia or Europe.'),
  ('8115b662-6d19-4cc9-abf9-6fc379cb379c', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 36 countries in the Americas or Oceania whose capital''s standard time is behind UTC.'),
  ('790e8a65-441f-4e6d-bf09-612661db121e', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 39 countries in Africa or Asia whose capital is south of the Equator.'),
  ('0cd6d4fb-ce51-4406-a89f-77414af24e62', 'world_asia_europe', array['asia', 'europe']::text[], 'Eliminate all 50 countries in Asia or Europe where most people are Muslim.'),
  ('0cd6d4fb-ce51-4406-a89f-77414af24e62', 'world_africa', array['africa']::text[], 'Eliminate all 50 countries in Africa where most people are Muslim.'),
  ('ff092ff6-e895-49fc-a25b-69c906b51211', 'world_africa_asia', array['asia', 'africa']::text[], 'Eliminate all 62 countries in Africa or Asia with a metro (subway) system.'),
  ('ff092ff6-e895-49fc-a25b-69c906b51211', 'world_europe', array['europe']::text[], 'Eliminate all 62 countries in Europe with a metro (subway) system.'),
  ('5a12f9ac-fd9c-4aeb-8939-deed27ea2bb7', 'world_asia_europe', array['asia', 'europe']::text[], 'Eliminate all 54 countries in Asia or Europe where traffic drives on the left.'),
  ('5a12f9ac-fd9c-4aeb-8939-deed27ea2bb7', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 54 countries in the Americas or Oceania where traffic drives on the left.'),
  ('b7e0a363-1312-4226-8c71-333d5183e304', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 58 countries in Africa or Asia where English is an official language.'),
  ('b7e0a363-1312-4226-8c71-333d5183e304', 'world_americas_oceania_europe', array['europe', 'americas_oceania']::text[], 'Eliminate all 58 countries in Europe, the Americas or Oceania where English is an official language.'),
  ('f7f1c05f-aad1-469c-a6fd-ebb6a8268bf9', 'world_africa_europe', array['africa', 'europe']::text[], 'Eliminate all 67 countries in Africa or Europe whose national flag shows at least one star.'),
  ('f7f1c05f-aad1-469c-a6fd-ebb6a8268bf9', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 67 countries in the Americas or Oceania whose national flag shows at least one star.'),
  ('a46506d0-dfae-422d-a42a-5efded0b0d0c', 'world_africa_europe', array['africa', 'europe']::text[], 'Eliminate all 45 countries in Africa or Europe whose national flag includes black.'),
  ('a46506d0-dfae-422d-a42a-5efded0b0d0c', 'world_americas_oceania_asia', array['asia', 'americas_oceania']::text[], 'Eliminate all 45 countries in Asia, the Americas or Oceania whose national flag includes black.'),
  ('e68b1a32-f71a-4669-9b95-b238e5dfd553', 'world_africa', array['africa']::text[], 'Eliminate all 68 countries in Africa that were at least partly under British colonial rule.'),
  ('e68b1a32-f71a-4669-9b95-b238e5dfd553', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 68 countries in the Americas or Oceania that were at least partly under British colonial rule.'),
  ('bff46d56-2dd4-4b1e-a874-3bfa9d40f63d', 'world_americas_oceania_asia', array['asia', 'americas_oceania']::text[], 'Eliminate all 50 countries in Asia, the Americas or Oceania with at least 30 million people.'),
  ('bff46d56-2dd4-4b1e-a874-3bfa9d40f63d', 'world_africa_europe', array['africa', 'europe']::text[], 'Eliminate all 50 countries in Africa or Europe with at least 30 million people.'),
  ('3c13cd57-f389-46db-bc7c-ae17f50782a6', 'world_africa_asia_europe', array['africa', 'asia', 'europe']::text[], 'Eliminate all 46 island countries in Africa, Asia or Europe.'),
  ('3c13cd57-f389-46db-bc7c-ae17f50782a6', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 46 island countries in the Americas or Oceania.'),
  ('b5e9a043-e94f-4ed8-9949-bb9da0ca7aa6', 'world_americas_oceania_asia_europe', array['asia', 'europe', 'americas_oceania']::text[], 'Eliminate all 57 member countries of the Organisation of Islamic Cooperation (OIC) in Asia, Europe, the Americas or Oceania.'),
  ('b5e9a043-e94f-4ed8-9949-bb9da0ca7aa6', 'world_africa', array['africa']::text[], 'Eliminate all 57 member countries of the Organisation of Islamic Cooperation (OIC) in Africa.'),
  ('68b99eae-9e84-4add-a854-315fb75c98b2', 'world_americas_oceania_asia', array['asia', 'americas_oceania']::text[], 'Eliminate all 43 countries in Asia, the Americas or Oceania where GDP per person is at least 30,000 US dollars a year.'),
  ('68b99eae-9e84-4add-a854-315fb75c98b2', 'world_europe', array['europe']::text[], 'Eliminate all 43 countries in Europe where GDP per person is at least 30,000 US dollars a year.'),
  ('a9704515-d534-487e-82fc-083c093573a2', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 43 countries in Africa or Asia whose head of state is a monarch.'),
  ('a9704515-d534-487e-82fc-083c093573a2', 'world_americas_oceania_europe', array['europe', 'americas_oceania']::text[], 'Eliminate all 43 countries in Europe, the Americas or Oceania whose head of state is a monarch.'),
  ('6065ea42-6f31-4ef3-be0a-fd9100417e63', 'world_africa_asia_europe', array['africa', 'asia', 'europe']::text[], 'Eliminate all 38 countries in Africa, Asia or Europe with fewer than 1 million people.'),
  ('6065ea42-6f31-4ef3-be0a-fd9100417e63', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 38 countries in the Americas or Oceania with fewer than 1 million people.'),
  ('11943e7a-28ca-42dc-a5e9-a756324604cf', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 48 countries in Africa or Asia where a Nobel Peace Prize winner was born.'),
  ('11943e7a-28ca-42dc-a5e9-a756324604cf', 'world_americas_oceania_europe', array['europe', 'americas_oceania']::text[], 'Eliminate all 48 countries in Europe, the Americas or Oceania where a Nobel Peace Prize winner was born.'),
  ('4a950464-5617-4817-8f91-b735bd32762f', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 61 countries in Africa or Asia that won at least one gold medal at the Paris 2024 Olympics.'),
  ('4a950464-5617-4817-8f91-b735bd32762f', 'world_europe', array['europe']::text[], 'Eliminate all 61 countries in Europe that won at least one gold medal at the Paris 2024 Olympics.'),
  ('ab3cac71-424d-47af-aedd-4170fd7ed5e9', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 56 member countries of the Commonwealth of Nations in Africa or Asia.'),
  ('ab3cac71-424d-47af-aedd-4170fd7ed5e9', 'world_americas_oceania_europe', array['europe', 'americas_oceania']::text[], 'Eliminate all 56 member countries of the Commonwealth of Nations in Europe, the Americas or Oceania.'),
  ('182d3088-6b53-4b0f-9bf3-4a8db46aea8e', 'world_europe', array['europe']::text[], 'Eliminate all 38 member countries of the OECD in Europe.'),
  ('d97e5955-fae7-45d4-ade3-0501fecf2ecd', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 39 countries in Africa or Asia that were once ruled by a communist party as a one-party state but no longer are.'),
  ('d97e5955-fae7-45d4-ade3-0501fecf2ecd', 'world_europe', array['europe']::text[], 'Eliminate all 39 countries in Europe that were once ruled by a communist party as a one-party state but no longer are.'),
  ('d43c8089-f44c-45f8-a121-88108d9069c8', 'world_africa_asia', array['africa', 'asia']::text[], 'Eliminate all 43 countries in Africa or Asia with land that was a province of the Roman Empire at its greatest extent.'),
  ('d43c8089-f44c-45f8-a121-88108d9069c8', 'world_europe', array['europe']::text[], 'Eliminate all 43 countries in Europe with land that was a province of the Roman Empire at its greatest extent.'),
  ('e7345e2e-0fd4-4018-b60e-5587354e3b96', 'world_africa_asia_europe', array['africa', 'asia', 'europe']::text[], 'Eliminate all 49 countries in Africa, Asia or Europe that were founding members of the United Nations.'),
  ('e7345e2e-0fd4-4018-b60e-5587354e3b96', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 49 countries in the Americas or Oceania that were founding members of the United Nations.'),
  ('a36ef1fd-a894-4eab-8041-b2cbdd75fad6', 'world_americas_oceania', array['americas_oceania']::text[], 'Eliminate all 37 UN member states in the Americas or Oceania that the United Nations lists as Small Island Developing States.');

create temporary table rw4_parts on commit drop as
select d.parent, d.key, x.ids,
       public.statement_with_count(d.template, cardinality(x.ids)) statement,
       (substr(md5('rework-world:' || d.parent || ':' || d.key), 1, 8) || '-' || substr(md5('rework-world:' || d.parent || ':' || d.key), 9, 4) || '-4'
        || substr(md5('rework-world:' || d.parent || ':' || d.key), 14, 3) || '-a' || substr(md5('rework-world:' || d.parent || ':' || d.key), 18, 3) || '-'
        || substr(md5('rework-world:' || d.parent || ':' || d.key), 21, 12))::uuid as id
from rw4_def d
join public.questions q on q.id = d.parent and q.status::text = 'suspended' and q.removed_reason like 'rework: split%'
join public.question_versions v on v.question_id = q.id and v.version = q.current_version
cross join lateral (
  select array_agg(c.id order by c.id) ids from unnest(v.matching_country_ids) m join public.countries c on c.id = m and c.playable
  where c.continent::text = any (d.regions)) x
where cardinality(x.ids) between 10 and 35;

delete from rw4_parts p where exists (select 1 from public.questions x where x.id = p.id)
  or exists (select 1 from public.questions s join public.question_versions sv on sv.question_id = s.id and sv.version = s.current_version
             where s.replaces_question_id = p.parent and s.status::text = 'published'
               and (select array_agg(e order by e) from unnest(sv.matching_country_ids) e) = p.ids);

insert into public.questions
select (jsonb_populate_record(null::public.questions, to_jsonb(q) || jsonb_build_object(
  'id', p.id, 'seed_key', null, 'status', 'published',
  'statement', p.statement, 'statement_i18n', '{}'::jsonb,
  'answer_type', 'explicit_country_set', 'rule', null,
  'explicit_country_ids', to_jsonb(p.ids), 'uncertain_country_ids', '[]'::jsonb,
  'current_version', 1, 'revision', 1,
  'topic_key', coalesce(q.topic_key, q.id::text) || ':' || p.key,
  'duplicate_of', null, 'superseded_by', null, 'supersedes_seed_keys', '[]'::jsonb, 'replaces_question_id', q.id,
  'world_only', true, 'world_eligible', true, 'eligible_continents', '[]'::jsonb,
  'final_world', false, 'final_continents', '[]'::jsonb,
  'removed_reason', null, 'removed_by', null, 'removed_at', null,
  'approved_by', null, 'verified_by', null, 'created_by', null, 'updated_by', null, 'last_reviewed_by', null,
  'created_at', now(), 'updated_at', now(), 'first_published_at', now(),
  'verification_notes', trim(coalesce(q.verification_notes, '') || ' Divided from question ' || q.id || ' for World (' || p.key || ', rework 2026-12).')
))).*
from rw4_parts p join public.questions q on q.id = p.parent;

insert into public.question_versions (question_id, version, statement, statement_i18n, category_id, difficulty, answer_type, rule,
  explicit_country_ids, definition, explanation, explanation_i18n, source_name, source_url, reference_period, family, leakage_risk,
  source_quality, matching_country_ids, unknown_country_ids, published_by)
select n.id, 1, n.statement, n.statement_i18n, v.category_id, v.difficulty, n.answer_type, null,
  n.explicit_country_ids, v.definition, v.explanation, v.explanation_i18n, v.source_name, v.source_url, v.reference_period, v.family,
  v.leakage_risk, v.source_quality, n.explicit_country_ids, '{}', null
from public.questions n join rw4_parts p on p.id = n.id
join public.questions q on q.id = p.parent
join public.question_versions v on v.question_id = q.id and v.version = q.current_version;

insert into public.question_events (question_id, action, details)
select id, 'rework_world_part', jsonb_build_object('parent', parent, 'part', key, 'answers', cardinality(ids)) from rw4_parts;
