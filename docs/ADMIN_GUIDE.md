# Admin guide

Sign in with an admin account and open **Admin** from the account menu (top right), or go to `/admin`. The admin area is in English only. Every admin action is checked on the server (`require_admin()` in SQL); hiding the menu is not the protection.

To grant the admin role to another user, run `insert into public.user_roles (user_id, role, granted_by) select id, 'admin', '<your name>' from auth.users where email = '<their email>';` in the SQL Editor.

Each section opens with three short blocks: **What this is**, **How it works** and **What you can do**. A status tag next to the title says honestly how far the section is built: **Live**, **Partial**, **Experimental** or **Not configured**.

## Sections

| Section | Path | What it is for |
|---|---|---|
| Overview | `/admin` | Player and attempt counts, the library (by stage, category group, freshness and source, and progress towards 500 published questions), upcoming schedule |
| Question Library | `/admin/questions` | Search, filter and review every question; bulk review; freshness audit |
| Add Question | `/admin/questions/new` | Create a question by hand, or describe it and let research prepare a candidate to review |
| Question Discovery | `/admin/discovery` | Batch discovery jobs, topic ideas, candidates waiting for review (Partial: research needs a server key) |
| Question Algorithm | `/admin/algorithm` | Explore how the generator would build a challenge, without saving anything |
| Challenge Preview | `/admin/generator` | Generate, validate and save a real challenge |
| Challenge Management | `/admin/challenges`, `/admin/schedule` | Saved challenges, the daily schedule, the Continents pool |
| Source Management | `/admin/sources`, `/admin/countries` | Datasets, cited sources, evidence websites, the country registry |
| Player Reports | `/admin/reports`, `/admin/feedback` | "Should something else count?" reports and feedback |
| Analytics | `/admin/analytics`, `/admin/players` | Activity and player statistics |
| Settings | `/admin/settings` | Category groups and categories, read-only game configuration |

## Question lifecycle

The database keeps its existing status values; the admin area shows clearer labels.

| Label | Meaning | How a question gets there |
|---|---|---|
| Draft | Being written | New question, or sent back |
| AI discovered | Created from an AI suggestion, unverified | Only the system sets it (Discovery) |
| Needs verification | Waiting for an admin to check facts and evidence | "Save and submit for verification" |
| Needs investigation | Something is unclear; a note says what | Admin, with a note |
| Evidence verified | An admin checked the answer set against evidence | Admin, with a note, only when readiness is clear |
| Dataset verified | Rule over a published dataset (seed questions) | System only |
| Published | In the live pool | **Approve and publish** only |
| Rejected / Archived | End states | Admin (rejecting needs a note) |

Rules the server enforces:

- **Saving never publishes.** Publishing is a separate approval step that records who approved it and when (`approved_by`, `approved_at`).
- An AI-discovered question cannot be verified directly: it must go to Needs verification first, and it can be published only after it is Evidence verified.
- **Evidence verified** needs a note and an empty readiness list. For an explicit country list, readiness requires: completeness confirmed, no uncertain countries, at least one evidence item, and a verification method.
- A published question cannot be moved to another status by hand: unpublish it first. A verified or published list cannot be weakened (marked incomplete or given uncertain countries) without un-verifying it first.
- Editing a published question creates a new version. Existing challenges keep the version they were built with.

## Question stages

The library also shows a **stage**, the vocabulary from the third batch, worked out from the status and the evidence:
Discovered, Research in progress, Needs evidence, Needs clarification, Verification failed, Ready for review, Approved, Published,
Rejected, Archived (and Draft). Filter by stage in the library, or click a stage on the Overview. Approval is manual by default.

## Freshness

Every question has a freshness class (stable, periodic or historical), a reference period and a next review date.

- **Up to date**: nothing to do.
- **Review due**: the dataset behind the question has a newer reference period than the question, or its review date has passed. It stays in play; check it and press **Mark reviewed**, or replace it.
- **Outdated (out of play)**: a newer published question replaces it (the library questions list the ones they supersede). It leaves the generator pool but stays in the library with its history and evidence. Nothing is deleted.

**Run audit** (Question Library) refreshes these states and lists questions needing attention, published questions with identical answer sets, and sources flagged as unavailable.

## Question Library

- Search by statement text or **by country** (shows every question whose answer set contains that country), and filter by status, verification state, group, category, difficulty and source. Filters live in the address bar, so a filtered view can be bookmarked or shared with another admin.
- Status chips at the top show how many questions are in each state; clicking one filters to it.
- Tick rows (or the header box) to **bulk review**: approve (dataset-rule questions from the seed or import only), republish, reject or archive. A dialog shows the count and asks you to type the exact confirmation, for example `APPROVE 12`; the server checks it again.
- Clicking a row opens the details drawer: readiness checklist, answer countries, evidence, the impact preview (how many countries the question removes from the world and from each continent), history, and the workflow buttons (Submit for verification, Verify, Approve and publish, Reject, Edit).

## Writing a question

- Statement (with optional translations), category, difficulty 1 to 5, family, leakage risk, time scope (current, as of a date, a period, ever), reference period, interest (1 to 5), inclusion and exclusion criteria, explanation and source.
- Answer: either an explicit country list (country selector with search, flags, chips, "show selected only" and "clear all"; non-playable entities are shown but cannot be picked) or a rule over a dataset attribute (for example `population > 100000000`).
- **Completeness:** for an explicit list, record whether the list is confirmed complete, list any uncertain countries and say how it was verified.
- **Evidence:** add sources with name, URL (https only), type, publication and update dates, access date, excerpt, the countries it supports, and whether it supports, contradicts or only gives context. Removing evidence keeps it in history (soft delete) with a reason.
- **Preview** shows the resulting answer set, readiness issues in plain English, and the elimination impact table.

## Add Question

**Add question** offers two choices:

1. **Create manually** opens the full editor (below).
2. **Research it for me**: type a question or topic, for example "Countries that have hosted the Commonwealth Games". The server function `discovery-worker` asks Claude (with web search and web fetch) to propose the wording and either a rule over one of the game's datasets or a list of countries, each with a source page and a sentence quoted from it. The server then opens each cited page itself and looks for the quoted sentence. A country counts as found only if its sentence is on the page and names it; the rest are listed as **Not confirmed**.

The review screen shows which kind of answer it is ("Answers from a cited dataset" or "Answers proposed by AI: check them"), the countries, the sources with their check result, the quoted sentences, any ambiguities, and collapsed advanced details. For each unconfirmed country choose **I checked: keep it** or **Remove**. **Approve and add** needs the "I checked the sources" box for AI-proposed lists and publishes the question; **Save draft** keeps it in the library; **Reject** keeps it as rejected; **Retry research** runs it again. Without the `ANTHROPIC_API_KEY` secret the page says research is not set up; manual creation always works.

## Question Discovery

**Discovery jobs** research many topics in the background. Start one with a description, an optional category group and a number of topics (up to the configured batch size). The job first asks the AI for distinct topics that are not already in the library, then researches each one like Add Question does. Each topic becomes a candidate for review; nothing is published by a job.

- **Run now** researches up to three due items immediately. A scheduled call can do the same (see DEPLOYMENT.md).
- **Pause**, **Resume**, **Cancel** and **Retry failed** control a job. Failed items retry automatically after 1, 5 and 30 minutes, then stop.
- Limits (from `game_config`): 30 research items a day, 20 topics per job, 3 active jobs. The page shows today's usage.
- Open a job to see each item, its attempts and errors, and a **review result** link.

The older topic workbench below it still works:


1. **Topics** are ideas only. The 12 example topics (for example Olympic hosts, Formula 1 Grand Prix hosts, countries with nuclear power plants) are seeded with definition notes and **no answers**. Add your own, set a status (idea, researching, candidate created, parked, rejected).
2. **AI research (optional).** "Ask AI for suggestions" calls the server-side function `discover-questions`. It is shown as **Not configured** until the function is deployed with an `ANTHROPIC_API_KEY` secret (see DEPLOYMENT.md). The key never reaches the browser. AI output is treated as unverified: suggested statements, definitions, proposed countries, candidate sources, ambiguities and missing evidence are shown for review. Proposed sources are leads to check, not evidence.
3. **Use as draft** copies a suggestion into the candidate form. Country names are matched only exactly (name, translated name, alias or id); anything that does not match is listed for you to resolve by hand.
4. **Create candidate** saves an AI-based candidate as **AI discovered**, or a hand-made one as **Draft**. Either way it goes through the normal verification and approval steps above. Nothing is published automatically.

## Question Algorithm (explorer)

The generator is point-budget aware. Scoring is one point per missed or wrong country, so a round's matching set is the most a player can lose in it. A non-final round may not have more matching countries than a set share of the starting points (World: 1.5 × 50 = 75 countries; Continents: 1 × the starting points, which are one per four playable countries, computed from the registry), smaller sets are preferred above the starting points in World and above 60% of them in Continents, and a whole sequence is rejected if a typical simulated player (finds 85% of matches, picks 2% of the others by mistake) is expected to lose more than 85% of the starting points. These shares are in `src/lib/engine/config.ts` (`pointBudget`); `pnpm engine:simulate` re-runs the simulations (results in `docs/simulations/`).

Pick the mode (World or a continent), optionally a hidden country, number of rounds, difficulty range, how much each round may remove (min and max %), variety, novelty, a seed, and per-group weights (0 excludes a group, 2 doubles its weight). **Run** simulates the generator in a web worker and shows:

- a summary with the difficulty curve, category/group distribution, the starting points and the typical player's expected loss;
- for each round, the point budget ("missing every match would cost N of P starting points");
- for each round: the chosen question and why, the eligible alternatives with their ranking, and the rejected questions grouped by reason (for example "would eliminate the hidden country", "removes too few countries");
- if it fails, the reason and which questions were excluded up front.

The explorer **saves nothing**: no challenge, no generation run, no attempt (checked by E2E-44). Ranking scores are visible only here, to admins.

## Challenge Preview (generator)

Pick World or a continent, a seed, the difficulty range and the number of rounds, then run. The generator is deterministic: the same seed and question bank give the same challenge. The page shows each round, a validation checklist, and readable reasons when it fails. **Save** sends only the question version IDs and the hidden country; the server recomputes and re-validates everything before storing it.

Rules the generator and the server enforce:

- World: 8 to 10 rounds. Continent: 5 to 7 rounds.
- The final round starts with 5 to 8 countries and has difficulty 4 or 5. The first round has difficulty 3 or less, and difficulty never drops by more than 1 between rounds.
- No round removes zero countries or the hidden country. Each question family is used once.
- Israel is never the hidden country and is always eliminated (`never_hidden` in `game_config`).
- No question with unknown data for countries still in play.
- Questions in a disabled category or group are left out of the pool.

## Challenge Management

- **Challenges:** saved challenges with their status (validated, published, unpublished, archived). A challenge on a published day cannot be unpublished or archived.
- **Schedule:** each day holds up to three World challenges in slot order. Save a draft for a date, then publish it. A published day cannot be edited, and can be unpublished only while nobody has played it. Add new days before the current schedule runs out.
- **Continents pool:** every published continent challenge that is not on a schedule. To add one, save a continent challenge and publish it on the Challenges page. The Americas pool is the smallest.

## Source Management

Datasets used by rule questions, the sources cited by questions, and the websites used as evidence (with how many questions cite each). The Countries page shows the registry (playable status, entity type, continent and available facts); it is read-only because country data comes from the data pipeline (see DATA_SOURCES.md).

## Player Reports

Mark each report accepted, rejected or needs investigation, with notes. Reviewing a report never changes a question or a challenge. To act on it, edit the question, which creates a new version for future challenges only. Open reports lower a question's ranking in the generator until they are resolved.

## Settings

- **Category groups and categories:** 17 groups (for example Sports, Geography and Territory, Organizations and Alliances). Every category belongs to one group. Old category ids are kept, because published versions refer to them. You can add or edit categories and groups, and enable or disable them. Disabling removes their questions from the generator pool; it does not change published versions or existing challenges.
- **Game configuration:** read-only. Changing a game rule goes through a reviewed database migration, so it is never changed silently.
