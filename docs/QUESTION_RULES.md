# Question rules (since the December 2026 rework)

These rules decide which questions can be published and how the puzzle generator uses them. The goal is that a
new player can read a question, judge it in a few seconds and get most of it right.

## 1. Categories

Every published question belongs to one of these categories. The admin Add Question form only offers these
(older categories stay in the database for old questions, but cannot be picked for new ones).

| Category id | Name | Sub-categories |
| --- | --- | --- |
| `flags` | Flags | Flag colours; symbols (stars, crosses, animals, weapons); stripes, shapes and layouts |
| `capitals` | Capitals | Where capitals are (hemisphere, coast, height); capital names; capital vs largest city |
| `country_names` | Country names | What names mean; letters, lengths and endings; official long names |
| `globe_lines` | Lines on the globe | Equator, tropics, Arctic and Antarctic circles, prime meridian, hemispheres |
| `borders` | Borders | Neighbours, landlocked countries, number of borders, borders with a big country |
| `waters_mountains` | Rivers, seas and mountains | Coastlines and seas, rivers and lakes, mountains and heights, islands, deserts |
| `government_history` | Government and history | Monarchies and republics, federations, independence, former empires and states |
| `everyday_life` | Everyday life | Languages, religions, currencies, driving side, calling codes, time zones, food |
| `alliances` | Clubs and alliances | EU, NATO, African Union, ASEAN, Commonwealth, Arab League and other blocs |
| `sports_fame` | Sports and fame | World Cups, Olympics, famous sports and famous events |
| `size_bands` | Size bands | Area, population and density bands |
| `geography` | Geography | Other plain geography facts that fit no category above |
| `organizations` | Organizations | Other well-known international bodies |
| `economy` | Economy | Simple size-of-economy thresholds (GDP, GDP per person, big producers) |

The generator only uses these categories (`ALLOWED_CATEGORIES` in `src/lib/engine/config.ts`, `allowed_categories`
in `game_config`). A question in any other category is rejected with `category_not_allowed`.

## 2. What a good question looks like

- **Well known.** Most adults could answer it, or make a good guess, without looking anything up.
- **One simple test.** A plain yes/no fact or one threshold ("at least 50 million people"). No ranges
  ("between 10 and 20"), no date windows ("since 1990", "before 1950"), no hand-picked named lists
  ("home to the Louvre, the Prado and ...").
- **At least 5 answers, at most 20.** Questions with more than 20 answers are split into one question per
  Continents region (Asia, Europe, Africa, the Americas and Oceania), each with 5 to 20 answers.
- **The statement names the count.** "Eliminate all 12 countries in Africa where French is an official language."
  The database keeps the number in step with the answer list.
- **No near misses.** For number rules, a country within 5% of the cut-off counts as borderline and the generator
  will not use the question while that country is still on the map (`borderline_share` = 0.05).
- **Topics to avoid:** religion shares other than "most people are ...", Eurovision, public holidays, niche awards,
  UN statistical regions, and anything that changes every year unless it has a data year and update interval.

## 3. Difficulty

| Level | Meaning |
| --- | --- |
| 1 Easy | Most adults know it (NATO members, countries on the Equator, English as an official language) |
| 2 Medium | A keen player knows it or can reason it out (Arab League, driving on the left) |
| 3 Hard | Needs real geography knowledge (lowest point below sea level, landlocked developing countries) |
| 4 Expert | For the final round only: tricky facts with a clear source |

## 4. How the generator uses difficulty

A puzzle is split into four tiers: about the first 40% of rounds are tier 1, the next 30% tier 2, the next 20% tier 3
and the last 10% (always including the final round) tier 4. Continents split by the middle of each round. World splits
proportionally (largest share first, ties to the harder tier): 10 rounds = 4/3/2/1, 12 = 5/4/2/1, 15 = 6/4/3/2.

| Tier | Difficulty allowed | World cap | Continents cap |
| --- | --- | --- | --- |
| 1 | Easy (Medium allowed) | 20 | 8 |
| 2 | Medium (Easy allowed) | 25 | 12 |
| 3 | Hard (Medium allowed) | 35 | 15 |
| 4 | Expert or Hard (final round) | 35 | 20 |

- A round never uses a question harder than its tier, and one level easier is allowed.
- Difficulty never drops more than one level from one round to the next.
- The cap is the most countries a round may remove. In Continents it counts the countries still on the map; in World
  it counts the question's complete answer set.
- World puzzles have 10 to 15 rounds (the shortest valid length is used) and Continents puzzles 5 to 7.
- The final round must leave the hidden country alone and be difficulty 3 or 4.

If the library runs out, the generator stops and says which tier and pool ran out
(for example `tier_1_ran_out_in_world_pool`). It never quietly relaxes the rules.

## 5. The December 2026 clean-up

- 514 of the 1,002 published questions fit these rules: they moved to the new categories and some were re-rated.
- The other 488 were taken off the published list (status `suspended`, reason starting with `rework:`).
  They are in the admin Library under **Status → Rework review**, where each one can be restored to play
  (Restore selected) or deleted (Delete permanently).
- Kept questions with more than 20 answers were split per region; the originals are in the same review list
  as "split into N region parts".

## 6. Finding gaps

`pnpm questions:gaps --pool <export.json>` reports, per Continents region and for World, how many allowed
questions each tier has, how many fit each tier's cap, how many can be a final round, and how many more are
needed for 30 puzzles per region and 10 World puzzles. Export the pool from the admin Generator page
("Download pool") or with `select public.admin_generator_pool()`.
