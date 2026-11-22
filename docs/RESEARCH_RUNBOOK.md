# Research runbook: filling a question batch

This page tells a Claude session how to research the questions for an active batch. A scheduled task runs it every hour. It is also the procedure to follow by hand.

Everything happens on the hosted Supabase project `rpfjxndnedltqajxoweu`, through the Supabase connector (`execute_sql`).

## Rules

- **Never `DELETE` or `DROP` on hosted.** Mark rows instead.
- **Never schedule `pg_cron` jobs.**
- **Research must be free.** Use web search and the database's own page fetcher (`research_probe`, `extensions.http_get`). Never use a paid API.
- **Nothing is invented.** Every answer country must appear in a source the database checks. At least one source must be authoritative: type `dataset`, `international_organization` or `government`. Add a second, independent source (for example Wikipedia, type `reference`).
- **Keep questions generic** and spread them over each category's sub-topics. Players should recognise the topic.
- **Banned question types** (`research_load` rejects them):
  - shared UNESCO intangible heritage listings
  - World Heritage sites, including site-name keyword questions
  - Convention on Migratory Species range states
  - submarine or undersea cables
  - UN statistics standard (M49) regions
  - Eurovision / Junior Eurovision and public-holiday calendars
  - a range of values ("between 5% and 20%", "100 to 299 TWh") or of years ("joined between 1900 and 1960")
  - a past cut-off date ("erupted since 2000", "joined before 1990")
- **Prefer well-known facts** in each category: one simple threshold or a plain yes/no fact (famous landmarks, major rivers, big producers, well-known memberships and records). Avoid niche trivia even when it is not on the banned list.
- **At least 5 answer countries.** `research_load` refuses a question whose answer has fewer than 5 countries (`too_few_answers`). Ahmad deleted most 2 to 4 country questions on 2026-11-22: a war between two countries, a two-country union, or a species found in three countries is too small for the game.
- **The statement names the count.** `research_load` rewrites it with `statement_with_count`, for example "Eliminate all 12 countries in South America" or "Eliminate the 5 countries that founded ASEAN". Write statements that start "Eliminate countries ..." or "Eliminate the ..." so the count fits.
- **Favour the best-known topics.** Before loading, ask whether a typical player has heard of it (major memberships, big rivers and seas, famous tournaments, well-known languages and currencies). Skip obscure wars, treaties, small unions and rarely seen animals.
- **Follow the batch's difficulty mix.** `research_load` refuses a question whose difficulty the batch's settings set to 0 (`difficulty_not_in_batch_mix`).
- **Add 1 to 3 glossary words** (`g`) for terms many players would not know, each with a one-sentence meaning. Use the exact spelling from the question text.

## 1. Find work

```sql
select id, batch_no, target_count, settings, last_activity_at, public.batch_ledger(id) ledger
from public.question_batches where kind = 'future' and status = 'researching';
```

Stop if no row comes back. Also stop if `last_activity_at` is less than 90 minutes old, because another session is working on it. Otherwise claim the batch:

```sql
update public.question_batches set last_activity_at = now() where id = '<id>';
```

From the ledger, `remaining` per category is how many verified questions that category still needs. `settings` holds:
- the difficulty mix (`difficulty`, weights for 1 to 4)
- the share of final-round questions (`final_round_pct`, which maps to `fw`)
- the admin's notes for research (`notes`)

## 2. Research and load

Write items in the compact form, then load them with `select public.research_load($j$[...]$j$::jsonb);`. Each item has these fields:

| Field | Meaning |
|---|---|
| `c` | category id |
| `k` | unique topic key, snake_case |
| `s` | the statement: "Eliminate countries ..." |
| `d` | difficulty, 1 to 4 |
| `def` | the exact rule: "A country counts if ..." |
| `inc` | the answer list in words |
| `exc` | near-misses that do not count |
| `x` | one fun fact |
| `ids` | ISO3 codes separated by spaces |
| `f` | `"stable"`, `"historical"`, `"static"` or `["periodic", nextYear, month]` |
| `rp` | reference period |
| `e` | evidence list (see below) |
| `fw` | true only when `d` is at least 3 and there are 4 to 35 answers |
| `fc` | continents for final rounds; needs at least 4 answers in that continent |
| `g` | glossary: `[["term", "one-sentence meaning"], ...]` |

Each evidence entry is `[name, url, type, "L" or "S", excerpt, "ISO3 ISO3 ..."]`:
- `"L"` means the source lists every answer.
- `"S"` means it supports only the listed codes.

Sources that work through the database fetcher:
- Our World in Data grapher CSVs (`https://ourworldindata.org/grapher/<slug>.csv`)
- World Bank API (`https://api.worldbank.org/v2/country/all/indicator/<code>?format=json&per_page=400&mrnev=1`)
- UN M49
- Olympedia
- official membership pages of international organizations
- national statistics sites

Check a page first with `select public.research_probe(array['<url>'], null);`.

`research_load` puts each item into the active batch while its category has room. It returns an id, or an error for that item.

## 3. Verify and advance

```sql
select public.verify_pending_sources(40);
select status::text, count(*) from public.questions where batch_id = '<id>' group by 1;
```

To see why a question failed, look at its failing checks:

```sql
select k.code, k.detail from public.question_checks k join public.questions q on q.id = k.question_id and k.revision = q.revision
where q.id = '<qid>' and not k.passed;
```

Fix a failing question, or replace it with a new one.

When every category reaches its target, the batch moves to **Ready for review**. The admin then presses **Approve & Publish**. Never publish it yourself.

## 4. Keep the repository in step (optional)

If a git checkout is available, add the same items to `data/library/batches/<batch_no>/<category>.json` and push them to the working branch.

## 5. Free sources that worked for batch 7

These sources can be read from the hosted database and were used for batch 7:

- **Holidays:** Nager.Date, plus officeholidays.com for the Asian and Gulf countries that Nager.Date lacks.
- **Languages and weekends:** Unicode CLDR `supplementalData.xml`.
- **Eurovision:** eurovisionworld.com. The official Eurovision and EBU sites refuse automated reading.
- **Oscars:** oscars.org ceremony pages.
- **Film festivals:** the FIAPF accredited-festivals page.
- **CIA World Factbook:** the open JSON at github.com/factbook/factbook.json. It gives national symbols and colours, capital coordinates and time zones, elevation extremes and coastline length.
- **Skyscrapers:** the CTBUH Skyscraper Center countries page (`skyscrapercenter.com/countries`).
- **Volcanoes:** the Smithsonian Global Volcanism Program Holocene volcano list, from its WFS CSV feed. The volcano.si.edu web pages return 403.
- **Daylight saving time:** timeanddate.com.
- **Energy production and use:** Our World in Data grapher CSVs (Energy Institute data). Examples are `oil-production-by-country`, `gas-prod-per-capita` and `per-capita-energy-use`.

Download a large raw file with `select public.research_fetch_raw('<url>');`. It is stored in `research_blob` and you parse it in SQL.

### Pitfalls

- **Factbook data needs checking.** Some Factbook time and elevation values are wrong or hard to parse, so check them by hand. Do not use its anthem adoption years.
- **Banned words.** The `wording_clear` check rejects words such as "best", "popular" and "famous" in a statement. Write "Academy Award for International Feature Film", not "Best International Feature".
- **Too many answers.** Questions with more than about 75 answers fail `engine_compatible`.
- **Full categories.** When a category is full, `research_load` refuses new items for it. Raise `question_batches.category_targets` and `settings.categories` first.
