# Question library rebuild: report

Status on 2026-11-20: **600 questions published** on the hosted dev project, in 6 initial parts of 100. All 6 parts were published together by `advance_batch`, and every question passed all 16 checks at publish time.

## Where the questions live

- Hosted database: `questions` (status `published`), with one `question_versions` row each and the evidence in `question_evidence`.
- Repository copy: `data/library/initial/<category>.json`, in the compact research format read by `scripts/build-library-sql.ts`. It holds the same 600 questions.
- Reserve: `data/library/reserve/sports.json` holds one verified question (Paris 2024 modern pentathlon medals). It is suspended on hosted because sports was already at its 42-question share. It can go into a later batch.

## Counts

| Category | Questions | | Category | Questions |
|---|---|---|---|---|
| geography | 84 | | sports | 42 |
| wildlife | 60 | | music_film | 36 |
| history | 54 | | technology | 36 |
| science_space | 48 | | landmarks | 36 |
| culture_heritage | 48 | | organizations | 30 |
| food_agriculture | 42 | | transport | 24 |
| festivals | 24 | | energy | 18 |
| unusual | 12 | | economy | 6 |

- Difficulty: 9 at level 1, 76 at level 2, 251 at level 3 and 264 at level 4.
- Freshness: 281 stable, 211 periodic (each with a reference year and a re-check date), 91 historical and 17 static.
- Final rounds: 299 questions are eligible for a World final round. Continent final-round pools are smaller: Africa 18, Europe 15, Americas 9 and Asia & Oceania 8.

## Sources

Every answer is backed by at least one authoritative source (dataset, government or international organization) that the database checker read, plus a second independent source. Nothing comes from a language model.

These are the main authoritative sources, with the number of questions that use each:

| Source | Questions |
|---|---|
| UNESCO Intangible Cultural Heritage (ich.unesco.org) | 127 |
| UNESCO World Heritage Centre (whc.unesco.org) | 116 |
| Our World in Data (FAO, IEA, IFR, ITU, UNOOSA series) | 75 |
| Convention on Migratory Species range states (cms.int) | 49 |
| World Bank WDI API | 49 |
| Olympedia (Paris 2024 medals) | 35 |
| Submarine Cable Map | 21 |
| UN M49 | 20 |
| ISO 4217 (SIX) | 16 |
| UN member states | 12 |
| Nobel Prize API | 11 |

Smaller official sources include NATO, the EU, UNOOSA, CERN, ICES, IORA, CEI, UfM, SACU, Benelux, the US Office of the Historian and the EIA.

## Fixes made while publishing

- **Category balance.** Four questions were moved to the category that fits them best and keeps every category on target:
  - clinker boats → transport
  - togyz kumalak → culture
  - Czech and Slovak puppetry → Music, Film & Entertainment
  - Taghrooda stays in culture
- **Duplicate clash.** Al-Taghrooda and Al-Ayyala (both UAE and Oman) briefly sat in the same category, which the duplicate check refuses. They are now in different categories.
- **Marked, not deleted.** Questions found to duplicate others (for example snow leopard and argali ranges) are marked `duplicate`. Nothing was deleted on hosted.

## Not done

- **Daily challenge schedule.** None has been generated. `schedule_days` is empty, and scheduling stays an admin step (`admin_set_schedule` / `admin_publish_schedule`).
- **Continent final rounds.** The Americas and Asia & Oceania final-round pools are thin. They are worth growing in the next batch.
