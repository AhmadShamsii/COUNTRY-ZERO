-- Kliminate rework, Phase 2b (2026-12-03): make big questions useful again.
--   * 21 big questions the first clean-up sent to review fit the new categories after all (colonial history, Roman
--     Empire, Olympic golds, Nobel prizes, space and science clubs, metro systems ...). They are published again in
--     their new category.
--   * Every kept question with more than 20 answers is split per Continents region; a region with more than 20 answers
--     is split again per area (for example Western Europe, West Africa, the Caribbean). Only parts with 5 to 20
--     answers are published. The original goes to the Rework review list as 'rework: split'.
--   * Questions that cannot be split into any 5 to 20 part stay as they are.
-- Idempotent: parts have fixed ids and are only created once; every update only touches rows not yet in their target state.

create temporary table rw2_area (country text primary key, area text not null, label text not null) on commit drop;
insert into rw2_area values
  ('AFG', 'south_asia', 'South Asia'),
  ('AGO', 'central_africa', 'Central Africa'),
  ('ALB', 'south_europe', 'Southern Europe'),
  ('AND', 'south_europe', 'Southern Europe'),
  ('ARE', 'west_asia', 'Western Asia'),
  ('ARG', 'south_america', 'South America'),
  ('ARM', 'west_asia', 'Western Asia'),
  ('ATG', 'caribbean', 'the Caribbean'),
  ('AUS', 'oceania', 'Oceania'),
  ('AUT', 'west_europe', 'Western Europe'),
  ('AZE', 'west_asia', 'Western Asia'),
  ('BDI', 'east_africa', 'East Africa'),
  ('BEL', 'west_europe', 'Western Europe'),
  ('BEN', 'west_africa', 'West Africa'),
  ('BFA', 'west_africa', 'West Africa'),
  ('BGD', 'south_asia', 'South Asia'),
  ('BGR', 'east_europe', 'Eastern Europe'),
  ('BHR', 'west_asia', 'Western Asia'),
  ('BHS', 'caribbean', 'the Caribbean'),
  ('BIH', 'south_europe', 'Southern Europe'),
  ('BLR', 'east_europe', 'Eastern Europe'),
  ('BLZ', 'north_central_america', 'North and Central America'),
  ('BOL', 'south_america', 'South America'),
  ('BRA', 'south_america', 'South America'),
  ('BRB', 'caribbean', 'the Caribbean'),
  ('BRN', 'southeast_asia', 'Southeast Asia'),
  ('BTN', 'south_asia', 'South Asia'),
  ('BWA', 'southern_africa', 'Southern Africa'),
  ('CAF', 'central_africa', 'Central Africa'),
  ('CAN', 'north_central_america', 'North and Central America'),
  ('CHE', 'west_europe', 'Western Europe'),
  ('CHL', 'south_america', 'South America'),
  ('CHN', 'central_east_asia', 'Central and East Asia'),
  ('CIV', 'west_africa', 'West Africa'),
  ('CMR', 'central_africa', 'Central Africa'),
  ('COD', 'central_africa', 'Central Africa'),
  ('COG', 'central_africa', 'Central Africa'),
  ('COL', 'south_america', 'South America'),
  ('COM', 'east_africa', 'East Africa'),
  ('CPV', 'west_africa', 'West Africa'),
  ('CRI', 'north_central_america', 'North and Central America'),
  ('CUB', 'caribbean', 'the Caribbean'),
  ('CYP', 'west_asia', 'Western Asia'),
  ('CZE', 'east_europe', 'Eastern Europe'),
  ('DEU', 'west_europe', 'Western Europe'),
  ('DJI', 'east_africa', 'East Africa'),
  ('DMA', 'caribbean', 'the Caribbean'),
  ('DNK', 'north_europe', 'Northern Europe'),
  ('DOM', 'caribbean', 'the Caribbean'),
  ('DZA', 'north_africa', 'North Africa'),
  ('ECU', 'south_america', 'South America'),
  ('EGY', 'north_africa', 'North Africa'),
  ('ERI', 'east_africa', 'East Africa'),
  ('ESP', 'south_europe', 'Southern Europe'),
  ('EST', 'north_europe', 'Northern Europe'),
  ('ETH', 'east_africa', 'East Africa'),
  ('FIN', 'north_europe', 'Northern Europe'),
  ('FJI', 'oceania', 'Oceania'),
  ('FRA', 'west_europe', 'Western Europe'),
  ('FSM', 'oceania', 'Oceania'),
  ('GAB', 'central_africa', 'Central Africa'),
  ('GBR', 'north_europe', 'Northern Europe'),
  ('GEO', 'west_asia', 'Western Asia'),
  ('GHA', 'west_africa', 'West Africa'),
  ('GIN', 'west_africa', 'West Africa'),
  ('GMB', 'west_africa', 'West Africa'),
  ('GNB', 'west_africa', 'West Africa'),
  ('GNQ', 'central_africa', 'Central Africa'),
  ('GRC', 'south_europe', 'Southern Europe'),
  ('GRD', 'caribbean', 'the Caribbean'),
  ('GTM', 'north_central_america', 'North and Central America'),
  ('GUY', 'south_america', 'South America'),
  ('HND', 'north_central_america', 'North and Central America'),
  ('HRV', 'south_europe', 'Southern Europe'),
  ('HTI', 'caribbean', 'the Caribbean'),
  ('HUN', 'east_europe', 'Eastern Europe'),
  ('IDN', 'southeast_asia', 'Southeast Asia'),
  ('IND', 'south_asia', 'South Asia'),
  ('IRL', 'north_europe', 'Northern Europe'),
  ('IRN', 'south_asia', 'South Asia'),
  ('IRQ', 'west_asia', 'Western Asia'),
  ('ISL', 'north_europe', 'Northern Europe'),
  ('ISR', 'west_asia', 'Western Asia'),
  ('ITA', 'south_europe', 'Southern Europe'),
  ('JAM', 'caribbean', 'the Caribbean'),
  ('JOR', 'west_asia', 'Western Asia'),
  ('JPN', 'central_east_asia', 'Central and East Asia'),
  ('KAZ', 'central_east_asia', 'Central and East Asia'),
  ('KEN', 'east_africa', 'East Africa'),
  ('KGZ', 'central_east_asia', 'Central and East Asia'),
  ('KHM', 'southeast_asia', 'Southeast Asia'),
  ('KIR', 'oceania', 'Oceania'),
  ('KNA', 'caribbean', 'the Caribbean'),
  ('KOR', 'central_east_asia', 'Central and East Asia'),
  ('KWT', 'west_asia', 'Western Asia'),
  ('LAO', 'southeast_asia', 'Southeast Asia'),
  ('LBN', 'west_asia', 'Western Asia'),
  ('LBR', 'west_africa', 'West Africa'),
  ('LBY', 'north_africa', 'North Africa'),
  ('LCA', 'caribbean', 'the Caribbean'),
  ('LIE', 'west_europe', 'Western Europe'),
  ('LKA', 'south_asia', 'South Asia'),
  ('LSO', 'southern_africa', 'Southern Africa'),
  ('LTU', 'north_europe', 'Northern Europe'),
  ('LUX', 'west_europe', 'Western Europe'),
  ('LVA', 'north_europe', 'Northern Europe'),
  ('MAR', 'north_africa', 'North Africa'),
  ('MCO', 'west_europe', 'Western Europe'),
  ('MDA', 'east_europe', 'Eastern Europe'),
  ('MDG', 'east_africa', 'East Africa'),
  ('MDV', 'south_asia', 'South Asia'),
  ('MEX', 'north_central_america', 'North and Central America'),
  ('MHL', 'oceania', 'Oceania'),
  ('MKD', 'south_europe', 'Southern Europe'),
  ('MLI', 'west_africa', 'West Africa'),
  ('MLT', 'south_europe', 'Southern Europe'),
  ('MMR', 'southeast_asia', 'Southeast Asia'),
  ('MNE', 'south_europe', 'Southern Europe'),
  ('MNG', 'central_east_asia', 'Central and East Asia'),
  ('MOZ', 'east_africa', 'East Africa'),
  ('MRT', 'west_africa', 'West Africa'),
  ('MUS', 'east_africa', 'East Africa'),
  ('MWI', 'east_africa', 'East Africa'),
  ('MYS', 'southeast_asia', 'Southeast Asia'),
  ('NAM', 'southern_africa', 'Southern Africa'),
  ('NER', 'west_africa', 'West Africa'),
  ('NGA', 'west_africa', 'West Africa'),
  ('NIC', 'north_central_america', 'North and Central America'),
  ('NLD', 'west_europe', 'Western Europe'),
  ('NOR', 'north_europe', 'Northern Europe'),
  ('NPL', 'south_asia', 'South Asia'),
  ('NRU', 'oceania', 'Oceania'),
  ('NZL', 'oceania', 'Oceania'),
  ('OMN', 'west_asia', 'Western Asia'),
  ('PAK', 'south_asia', 'South Asia'),
  ('PAN', 'north_central_america', 'North and Central America'),
  ('PER', 'south_america', 'South America'),
  ('PHL', 'southeast_asia', 'Southeast Asia'),
  ('PLW', 'oceania', 'Oceania'),
  ('PNG', 'oceania', 'Oceania'),
  ('POL', 'east_europe', 'Eastern Europe'),
  ('PRK', 'central_east_asia', 'Central and East Asia'),
  ('PRT', 'south_europe', 'Southern Europe'),
  ('PRY', 'south_america', 'South America'),
  ('QAT', 'west_asia', 'Western Asia'),
  ('ROU', 'east_europe', 'Eastern Europe'),
  ('RUS', 'east_europe', 'Eastern Europe'),
  ('RWA', 'east_africa', 'East Africa'),
  ('SAU', 'west_asia', 'Western Asia'),
  ('SDN', 'north_africa', 'North Africa'),
  ('SEN', 'west_africa', 'West Africa'),
  ('SGP', 'southeast_asia', 'Southeast Asia'),
  ('SLB', 'oceania', 'Oceania'),
  ('SLE', 'west_africa', 'West Africa'),
  ('SLV', 'north_central_america', 'North and Central America'),
  ('SMR', 'south_europe', 'Southern Europe'),
  ('SOM', 'east_africa', 'East Africa'),
  ('SRB', 'south_europe', 'Southern Europe'),
  ('SSD', 'east_africa', 'East Africa'),
  ('STP', 'central_africa', 'Central Africa'),
  ('SUR', 'south_america', 'South America'),
  ('SVK', 'east_europe', 'Eastern Europe'),
  ('SVN', 'south_europe', 'Southern Europe'),
  ('SWE', 'north_europe', 'Northern Europe'),
  ('SWZ', 'southern_africa', 'Southern Africa'),
  ('SYC', 'east_africa', 'East Africa'),
  ('SYR', 'west_asia', 'Western Asia'),
  ('TCD', 'central_africa', 'Central Africa'),
  ('TGO', 'west_africa', 'West Africa'),
  ('THA', 'southeast_asia', 'Southeast Asia'),
  ('TJK', 'central_east_asia', 'Central and East Asia'),
  ('TKM', 'central_east_asia', 'Central and East Asia'),
  ('TLS', 'southeast_asia', 'Southeast Asia'),
  ('TON', 'oceania', 'Oceania'),
  ('TTO', 'caribbean', 'the Caribbean'),
  ('TUN', 'north_africa', 'North Africa'),
  ('TUR', 'west_asia', 'Western Asia'),
  ('TUV', 'oceania', 'Oceania'),
  ('TZA', 'east_africa', 'East Africa'),
  ('UGA', 'east_africa', 'East Africa'),
  ('UKR', 'east_europe', 'Eastern Europe'),
  ('URY', 'south_america', 'South America'),
  ('USA', 'north_central_america', 'North and Central America'),
  ('UZB', 'central_east_asia', 'Central and East Asia'),
  ('VCT', 'caribbean', 'the Caribbean'),
  ('VEN', 'south_america', 'South America'),
  ('VNM', 'southeast_asia', 'Southeast Asia'),
  ('VUT', 'oceania', 'Oceania'),
  ('WSM', 'oceania', 'Oceania'),
  ('YEM', 'west_asia', 'Western Asia'),
  ('ZAF', 'southern_africa', 'Southern Africa'),
  ('ZMB', 'east_africa', 'East Africa'),
  ('ZWE', 'east_africa', 'East Africa'),
  ('VAT', 'south_europe', 'Southern Europe'),
  ('PSE', 'west_asia', 'Western Asia');

create temporary table rw2_rescue (id uuid primary key, cat text not null) on commit drop;
insert into rw2_rescue values
  ('601a3d8c-e98a-4604-ad79-111529ffdff9', 'sports_fame'),
  ('c9dbf133-1ee1-4adc-82b4-b3e1932a749f', 'alliances'),
  ('6dab1c13-d0dd-47fa-9237-6cd4b0078dea', 'size_bands'),
  ('a36ef1fd-a894-4eab-8041-b2cbdd75fad6', 'waters_mountains'),
  ('8c72a03a-3e1c-4868-af2a-cc39808fad78', 'government_history'),
  ('ccfad4ba-70c0-4365-a462-bf8ec8afc555', 'government_history'),
  ('fcc05ca1-bf8b-4479-b63c-acb0e24aef3d', 'government_history'),
  ('3397531e-a55b-487f-829a-00c5e2fa3eaa', 'government_history'),
  ('d43c8089-f44c-45f8-a121-88108d9069c8', 'government_history'),
  ('11943e7a-28ca-42dc-a5e9-a756324604cf', 'sports_fame'),
  ('e7345e2e-0fd4-4018-b60e-5587354e3b96', 'government_history'),
  ('e68b1a32-f71a-4669-9b95-b238e5dfd553', 'government_history'),
  ('e5e95464-246b-456f-b9d9-aa45e047d685', 'sports_fame'),
  ('d1125295-be70-4c03-93c3-4ab76533472e', 'sports_fame'),
  ('47fb9dd3-3847-4db3-8528-79e484534d7f', 'sports_fame'),
  ('5fca651b-e3c4-41f1-abb3-558a52c673ee', 'alliances'),
  ('2edd942b-daae-425c-a9ea-ecbc16ece044', 'alliances'),
  ('012f4f2d-8d7b-43f4-9bf1-13d5b9491302', 'alliances'),
  ('e0bec4c4-2767-49e7-aaf7-894122613931', 'sports_fame'),
  ('5721532d-6ff4-4734-a1d4-3bf642cb5f52', 'alliances'),
  ('f3eb2fa2-1cf9-4bcc-875c-c5b5726b61d0', 'alliances'),
  ('4a950464-5617-4817-8f91-b735bd32762f', 'sports_fame'),
  ('ff092ff6-e895-49fc-a25b-69c906b51211', 'everyday_life'),
  ('f438d71c-fd3f-46ae-9d87-d4c41bfb8a21', 'everyday_life');

create temporary table rw2_parent (id uuid primary key, template text not null) on commit drop;
insert into rw2_parent values
  ('a26c9239-66c0-44de-aa97-d276b6931dda', 'Eliminate all 21 countries in {R} where most people are Muslim.'),
  ('bab2d90c-cf89-4e60-9251-5942306a4a04', 'Eliminate all 23 countries in {R} where English is an official language.'),
  ('a34c923c-6b14-4290-8802-ac4528e90dd9', 'Eliminate all 23 countries in {R} where Arabic is an official language.'),
  ('d25f1ef7-f6a9-4a1a-8899-44bdd2843459', 'Eliminate all 25 countries in {R} where Islam is the official state religion.'),
  ('d7e4cf78-c58b-4e7d-b6f5-58e067f87900', 'Eliminate all 26 countries in {R} where French is an official language.'),
  ('9b2a64d0-b375-42ff-a6f8-f926cfacb780', 'Eliminate all 27 countries in {R} where most people are Muslim.'),
  ('f933ea6e-8023-4d68-a0f4-b1ec3b877ca2', 'Eliminate all 31 countries in {R} where most people are Christian.'),
  ('a9704515-d534-487e-82fc-083c093573a2', 'Eliminate all 43 countries in {R} whose head of state is a monarch.'),
  ('a46506d0-dfae-422d-a42a-5efded0b0d0c', 'Eliminate all 45 countries in {R} whose national flag includes black.'),
  ('0cd6d4fb-ce51-4406-a89f-77414af24e62', 'Eliminate all 50 countries in {R} where most people are Muslim.'),
  ('b7e0a363-1312-4226-8c71-333d5183e304', 'Eliminate all 58 countries in {R} where English is an official language.'),
  ('60221181-3f62-4408-93cb-978a3f24d1ce', 'Eliminate all 21 countries in {R} whose economy (GDP) is worth at least 1 trillion US dollars a year.'),
  ('ca2c7985-ed0d-44f5-a249-7b26d4dbc030', 'Eliminate all 24 countries in {R} where GDP per person is at least 50,000 US dollars a year.'),
  ('c1f7008c-df03-4875-b4dd-40a914c0a6b4', 'Eliminate all 32 countries in {R} whose economy (GDP) is worth at least 500 billion US dollars a year.'),
  ('68b99eae-9e84-4add-a854-315fb75c98b2', 'Eliminate all 43 countries in {R} where GDP per person is at least 30,000 US dollars a year.'),
  ('47a42b8f-7b23-4a3c-96c0-678a28401528', 'Eliminate all 31 countries in {R} with at least one nuclear power reactor in operation.'),
  ('708fc7c4-7332-458e-92e2-7e75719eb406', 'Eliminate all 22 countries in {R} with a coastline on the Mediterranean Sea.'),
  ('de28f773-e086-4548-bb78-1bd12f0c029f', 'Eliminate all 23 countries in {R} with at least 20 million people.'),
  ('2c2b6d64-23c2-4c8a-ad86-b395abe11c1f', 'Eliminate all 23 countries in {R} with an Atlantic Ocean coastline.'),
  ('3fac3b7d-1210-4607-8608-32ba7a51c488', 'Eliminate all 27 countries in {R} that share a land border with exactly three other countries.'),
  ('8ec499fb-c7a4-44d0-9a99-c6e0999499c6', 'Eliminate all 27 countries in {R} whose highest point is 5,000 metres or more above sea level.'),
  ('2dd0d92c-3767-4733-a6ed-1a7e10c0b626', 'Eliminate all 29 countries in {R} with a total area of at least 1 million square kilometres.'),
  ('30271af2-d408-4600-9972-17b17e325025', 'Eliminate all 31 countries in {R} with at least 50 million people.'),
  ('a882094b-20ca-46ad-b3a8-e1f4ee8135d0', 'Eliminate all 32 countries in {R} that the United Nations lists as Landlocked Developing Countries.'),
  ('674d15c8-d839-46d9-ab80-c0d351c6048d', 'Eliminate all 32 countries in {R} whose lowest point is below sea level.'),
  ('6065ea42-6f31-4ef3-be0a-fd9100417e63', 'Eliminate all 38 countries in {R} with fewer than 1 million people.'),
  ('790e8a65-441f-4e6d-bf09-612661db121e', 'Eliminate all 39 countries in {R} whose capital is south of the Equator.'),
  ('6c75741e-6b42-40f7-98bb-81ab0d45643c', 'Eliminate all 44 countries in {R} that are landlocked.'),
  ('3c13cd57-f389-46db-bc7c-ae17f50782a6', 'Eliminate all 46 island countries in {R}.'),
  ('bff46d56-2dd4-4b1e-a874-3bfa9d40f63d', 'Eliminate all 50 countries in {R} with at least 30 million people.'),
  ('d97e5955-fae7-45d4-ade3-0501fecf2ecd', 'Eliminate all 39 countries in {R} that were once ruled by a communist party as a one-party state but no longer are.'),
  ('26ff3ae5-31ec-4f37-ac96-c548ed0bf201', 'Eliminate all 22 member countries of OPEC+ in {R}.'),
  ('ff2eacef-b630-4847-a1a7-60e78bfc0af0', 'Eliminate all 22 member states of the Arab League in {R}.'),
  ('f936f06f-1160-40fe-825f-5d60a5d21d29', 'Eliminate all 23 member states of the Indian Ocean Rim Association (IORA) in {R}.'),
  ('f9107099-a49c-46b6-8b1b-59bdd762d5fc', 'Eliminate all 25 member states of the Association of Caribbean States (ACS) in {R}.'),
  ('437a183e-6f43-461f-8b35-f13eb85ce0f4', 'Eliminate all 32 member countries of NATO in {R}.'),
  ('3abd67ec-0823-418b-b64b-7dd9fd755a47', 'Eliminate all 33 member countries of CELAC, the Community of Latin American and Caribbean States in {R}.'),
  ('182d3088-6b53-4b0f-9bf3-4a8db46aea8e', 'Eliminate all 38 member countries of the OECD in {R}.'),
  ('ab3cac71-424d-47af-aedd-4170fd7ed5e9', 'Eliminate all 56 member countries of the Commonwealth of Nations in {R}.'),
  ('b5e9a043-e94f-4ed8-9949-bb9da0ca7aa6', 'Eliminate all 57 member countries of the Organisation of Islamic Cooperation (OIC) in {R}.'),
  ('b63d134a-db85-440e-acd0-9e9c650cd2cf', 'Eliminate all 21 countries in {R} that hosted a Formula One Grand Prix in 2025.'),
  ('801a07dd-8b74-4712-996b-eb26ee15aa9f', 'Eliminate all 21 countries in {R} whose phone calling code begins with +6.'),
  ('7ad07223-00a9-494e-8329-6e2640d62c60', 'Eliminate all 22 countries in {R} whose phone calling code begins with +5.'),
  ('9a37da74-b442-4156-94fb-327fad195980', 'Eliminate all 30 countries in {R} whose phone calling code begins with +9.'),
  ('d632e846-36c0-47f0-8b18-f98d5f3b2582', 'Eliminate all 33 countries in {R} whose phone calling code begins with +3.'),
  ('3c7bd583-4dc2-4491-9167-d298de3a7546', 'Eliminate all 21 countries in {R} that the Pan-American Highway network runs through.'),
  ('5a12f9ac-fd9c-4aeb-8939-deed27ea2bb7', 'Eliminate all 54 countries in {R} where traffic drives on the left.'),
  ('47f3388b-68ef-47d5-beeb-131aa9055baa', 'Eliminate all 21 countries in {R} that use more than one time zone.'),
  ('4c4e4864-7ced-4cd9-a7dc-47f1b370d429', 'Eliminate all 21 countries in {R} whose capital city lies within 5 degrees of the Equator.'),
  ('36ddfbdc-f299-4eba-9f5e-970c96e205d1', 'Eliminate all 21 countries in {R} whose national flag has three vertical stripes.'),
  ('4a43c0e7-bbe5-4712-acf3-ca7f8ae8185b', 'Eliminate all 22 countries in {R} whose currency is called a franc.'),
  ('e791c168-a9cd-495e-80f1-3de9bafe56f8', 'Eliminate all 22 countries in {R} whose official name is just their short name.'),
  ('2c4976fe-dc62-4f1a-bdfa-9004ce68eb6c', 'Eliminate all 24 countries in {R} whose highest point is less than 500 metres above sea level.'),
  ('20909fb0-c430-47d6-8f91-d82d9844c6fe', 'Eliminate all 26 countries in {R} that share a land border with exactly two other countries.'),
  ('3774e244-afa3-434d-9006-cd4ef16cec6f', 'Eliminate all 27 countries in {R} that are federations.'),
  ('e0554e35-04b5-4be1-a316-83373ccc22a9', 'Eliminate all 34 countries in {R} where a currency called a dollar is used.'),
  ('602a91ca-0a90-41bf-9fef-1a9724242c81', 'Eliminate all 35 countries in {R} whose capital is not their largest city.'),
  ('8115b662-6d19-4cc9-abf9-6fc379cb379c', 'Eliminate all 36 countries in {R} whose capital''s standard time is behind UTC.'),
  ('f7f1c05f-aad1-469c-a6fd-ebb6a8268bf9', 'Eliminate all 67 countries in {R} whose national flag shows at least one star.'),
  ('c9dbf133-1ee1-4adc-82b4-b3e1932a749f', 'Eliminate all 32 member countries of the International Energy Agency (IEA) in {R}.'),
  ('6dab1c13-d0dd-47fa-9237-6cd4b0078dea', 'Eliminate all 29 countries in {R} with at least 300 people per square kilometre.'),
  ('a36ef1fd-a894-4eab-8041-b2cbdd75fad6', 'Eliminate all 37 UN member states in {R} that the United Nations lists as Small Island Developing States.'),
  ('8c72a03a-3e1c-4868-af2a-cc39808fad78', 'Eliminate all 21 countries in {R} that founded the Organization of American States in 1948.'),
  ('ccfad4ba-70c0-4365-a462-bf8ec8afc555', 'Eliminate all 26 countries in {R} that were at least partly under Spanish colonial rule.'),
  ('fcc05ca1-bf8b-4479-b63c-acb0e24aef3d', 'Eliminate all 32 countries in {R} that founded the Organisation of African Unity in 1963.'),
  ('3397531e-a55b-487f-829a-00c5e2fa3eaa', 'Eliminate all 33 countries in {R} that were at least partly under French colonial rule.'),
  ('d43c8089-f44c-45f8-a121-88108d9069c8', 'Eliminate all 43 countries in {R} with land that was a province of the Roman Empire at its greatest extent.'),
  ('11943e7a-28ca-42dc-a5e9-a756324604cf', 'Eliminate all 48 countries in {R} where a Nobel Peace Prize winner was born.'),
  ('e7345e2e-0fd4-4018-b60e-5587354e3b96', 'Eliminate all 49 countries in {R} that were founding members of the United Nations.'),
  ('e68b1a32-f71a-4669-9b95-b238e5dfd553', 'Eliminate all 68 countries in {R} that were at least partly under British colonial rule.'),
  ('d1125295-be70-4c03-93c3-4ab76533472e', 'Eliminate all 27 countries in {R} that have won the Academy Award for International Feature Film.'),
  ('47fb9dd3-3847-4db3-8528-79e484534d7f', 'Eliminate all 31 countries in {R} that have won Miss Universe.'),
  ('5fca651b-e3c4-41f1-abb3-558a52c673ee', 'Eliminate all 23 member states of the European Space Agency (ESA) in {R}.'),
  ('2edd942b-daae-425c-a9ea-ecbc16ece044', 'Eliminate all 25 full member states of CERN in {R}.'),
  ('e0bec4c4-2767-49e7-aaf7-894122613931', 'Eliminate all 30 countries in {R} where a winner of the Nobel Prize in Physics was born.'),
  ('4a950464-5617-4817-8f91-b735bd32762f', 'Eliminate all 61 countries in {R} that won at least one gold medal at the Paris 2024 Olympics.'),
  ('ff092ff6-e895-49fc-a25b-69c906b51211', 'Eliminate all 62 countries in {R} with a metro (subway) system.'),
  ('f438d71c-fd3f-46ae-9d87-d4c41bfb8a21', 'Eliminate all 27 countries in {R} whose currency has no smaller unit in use (no decimal places).');

-- 1. Big questions that fit the new categories after all: published again in their new category.
create temporary table rw2_back on commit drop as
select q.id, r.cat from public.questions q join rw2_rescue r on r.id = q.id
where q.status::text = 'suspended' and q.removed_reason like 'rework:%';

insert into public.question_versions (question_id, version, statement, statement_i18n, category_id, difficulty, answer_type, rule,
  explicit_country_ids, definition, explanation, explanation_i18n, source_name, source_url, reference_period, family, leakage_risk,
  source_quality, matching_country_ids, unknown_country_ids, published_by)
select v.question_id, v.version + 1, v.statement, v.statement_i18n, b.cat, v.difficulty, v.answer_type, v.rule,
  v.explicit_country_ids, v.definition, v.explanation, v.explanation_i18n, v.source_name, v.source_url, v.reference_period, v.family,
  v.leakage_risk, v.source_quality, v.matching_country_ids, v.unknown_country_ids, null
from rw2_back b join public.questions q on q.id = b.id
join public.question_versions v on v.question_id = q.id and v.version = q.current_version;

update public.questions q set status = 'published'::public.question_status, category_id = b.cat, current_version = q.current_version + 1,
  removed_reason = null, removed_at = null, removed_by = null, updated_at = now(),
  approved_by = (select u.id from auth.users u where u.id = q.approved_by),
  verified_by = (select u.id from auth.users u where u.id = q.verified_by),
  created_by = (select u.id from auth.users u where u.id = q.created_by),
  updated_by = (select u.id from auth.users u where u.id = q.updated_by),
  last_reviewed_by = (select u.id from auth.users u where u.id = q.last_reviewed_by)
from rw2_back b where b.id = q.id;

insert into public.question_events (question_id, action, details)
select id, 'rework_restored', jsonb_build_object('category', cat) from rw2_back;

-- 2. Parts: per Continents region, and per area inside a region that still has more than 20 answers.
create temporary table rw2_scope on commit drop as
select p.id parent, p.template, c.continent::text region, c.id country, a.area, a.label area_label
from rw2_parent p
join public.questions q on q.id = p.id
  and (q.status::text = 'published' or (q.status::text = 'suspended' and q.removed_reason like 'rework: split%'))
join public.question_versions v on v.question_id = q.id and v.version = q.current_version
cross join lateral unnest(v.matching_country_ids) m
join public.countries c on c.id = m and c.playable
join rw2_area a on a.country = c.id;

create temporary table rw2_parts on commit drop as
with regions as (
  select parent, template, region, array_agg(country order by country) ids from rw2_scope group by 1, 2, 3
), cont as (
  select parent, template, region as key,
         case region when 'asia' then 'Asia' when 'europe' then 'Europe' when 'africa' then 'Africa' else 'the Americas and Oceania' end as label, ids
  from regions where cardinality(ids) between 5 and 20
), areas as (
  select s.parent, s.template, s.area as key, s.area_label as label, array_agg(s.country order by s.country) ids
  from rw2_scope s join regions r on r.parent = s.parent and r.region = s.region and cardinality(r.ids) > 20
  group by 1, 2, 3, 4
)
select x.parent, x.key, x.ids,
       public.statement_with_count(replace(x.template, '{R}', x.label), cardinality(x.ids)) statement,
       (substr(md5('rework-split:' || x.parent || ':' || x.key), 1, 8) || '-' || substr(md5('rework-split:' || x.parent || ':' || x.key), 9, 4) || '-4'
        || substr(md5('rework-split:' || x.parent || ':' || x.key), 14, 3) || '-a' || substr(md5('rework-split:' || x.parent || ':' || x.key), 18, 3) || '-'
        || substr(md5('rework-split:' || x.parent || ':' || x.key), 21, 12))::uuid as id
from (select * from cont union all select * from areas where cardinality(ids) between 5 and 20) x;
delete from rw2_parts p where exists (select 1 from public.questions x where x.id = p.id);

insert into public.questions
select (jsonb_populate_record(null::public.questions, to_jsonb(q) || jsonb_build_object(
  'id', p.id, 'seed_key', null, 'status', 'published',
  'statement', p.statement, 'statement_i18n', '{}'::jsonb,
  'answer_type', 'explicit_country_set', 'rule', null,
  'explicit_country_ids', to_jsonb(p.ids), 'uncertain_country_ids', '[]'::jsonb,
  'current_version', 1, 'revision', 1,
  'topic_key', coalesce(q.topic_key, q.id::text) || ':' || p.key,
  'duplicate_of', null, 'superseded_by', null, 'supersedes_seed_keys', '[]'::jsonb, 'replaces_question_id', q.id,
  'final_world', q.final_world and q.difficulty >= 3 and cardinality(p.ids) >= 4,
  'final_continents', '[]'::jsonb,
  'removed_reason', null, 'removed_by', null, 'removed_at', null,
  'approved_by', null, 'verified_by', null, 'created_by', null, 'updated_by', null, 'last_reviewed_by', null,
  'created_at', now(), 'updated_at', now(), 'first_published_at', now(),
  'verification_notes', trim(q.verification_notes || ' Split from question ' || q.id || ' for ' || p.key || ' (rework 2026-12).')
))).*
from rw2_parts p join public.questions q on q.id = p.parent;

insert into public.question_versions (question_id, version, statement, statement_i18n, category_id, difficulty, answer_type, rule,
  explicit_country_ids, definition, explanation, explanation_i18n, source_name, source_url, reference_period, family, leakage_risk,
  source_quality, matching_country_ids, unknown_country_ids, published_by)
select n.id, 1, n.statement, n.statement_i18n, n.category_id, n.difficulty, n.answer_type, null,
  n.explicit_country_ids, n.definition, n.explanation, n.explanation_i18n, n.source_name, n.source_url, n.reference_period, n.family,
  n.leakage_risk, n.source_quality, n.explicit_country_ids, '{}', null
from public.questions n join rw2_parts p on p.id = n.id;

-- Continents eligibility; a part can be a Continents final when it is hard enough and leaves room for a final pool.
update public.questions n set world_eligible = e.world, eligible_continents = e.continents,
  final_continents = case when n.difficulty >= 3 then e.final_continents_possible else '{}' end
from rw2_parts p, lateral public.question_eligibility(p.ids) e where n.id = p.id;

insert into public.question_events (question_id, action, details)
select id, 'rework_split_part', jsonb_build_object('parent', parent, 'part', key, 'answers', cardinality(ids)) from rw2_parts;

-- 3. Originals with parts go to the Rework review list.
update public.questions q
set status = 'suspended'::public.question_status,
    removed_reason = 'rework: split into ' || x.n || ' parts of 20 or fewer answers',
    removed_by = null, removed_at = now(), updated_at = now(),
    approved_by = (select u.id from auth.users u where u.id = q.approved_by),
    verified_by = (select u.id from auth.users u where u.id = q.verified_by),
    created_by = (select u.id from auth.users u where u.id = q.created_by),
    updated_by = (select u.id from auth.users u where u.id = q.updated_by),
    last_reviewed_by = (select u.id from auth.users u where u.id = q.last_reviewed_by)
from (select replaces_question_id parent, count(*) n from public.questions
      where replaces_question_id in (select id from rw2_parent) and status::text = 'published' group by 1) x
where x.parent = q.id and (q.status::text = 'published' or q.removed_reason like 'rework: split%')
  and q.removed_reason is distinct from 'rework: split into ' || x.n || ' parts of 20 or fewer answers';
