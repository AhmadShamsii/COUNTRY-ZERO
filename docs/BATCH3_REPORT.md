# Third batch: final report

Branch `batch3` (8 commits on top of `main`). Nothing is merged or deployed yet. The hosted database needs the update file
first (see 14).

## 1. What I found in the existing architecture

- React 19 + TypeScript + Vite + Tailwind frontend, TanStack Query, i18next in six languages. Supabase for auth, Postgres
  with row-level security, security-definer RPCs for every game and admin action, and Deno Edge Functions.
- Scoring was already authoritative in SQL (`submit_round`): one point per missed or wrong country, never below zero, no
  time penalty. World started with 50 points; Continents used a fixed 25 from `game_config`.
- Feedback was saved to a `feedback` table by an RPC and never emailed: there was no delivery code at all, which is why
  messages never reached an inbox.
- Account emails used Supabase's built-in sender. It delivers only to members of the Supabase project's team, a few per
  hour, so players outside the team never get the confirmation email. Your own sign-up worked because you are on the team.
- The question library had 45 seed questions (43 published), mostly population, area, GDP and energy rules over the
  cited datasets. There was no freshness tracking, the data was from 2023 or earlier, and Add Question was one long form.
- The generator (`src/lib/engine/generator.ts`) already had category limits, a difficulty curve, a novelty penalty from
  past usage and whole-sequence scoring, but no idea of points: a single round could match 95 countries against a
  50-point budget.

## 2. What was changed

- Continents starting points are computed from the registry: ceil(playable countries / 4) (Europe 11, Africa 14,
  Asia and Oceania 16, Americas 9), stored on the attempt when it starts. World stays 50. Scoring guide in How to Play and
  in-game scoring help; a lost point is shown as it happens.
- Feedback is stored first, then emailed from the server, with retries, duplicate and spam protection, and an admin inbox.
- One branded design for every account email (HTML and plain text, six templates).
- Fact data refreshed to the latest available years; library, freshness, stages, bulk review and audit.
- Add Question is now two choices (manual or research), with a review screen.
- Discovery jobs with limits, retries and pause/resume/cancel.
- Engine: point-budget limits, a whole-sequence check and simulations.
- Admin overview shows the library by stage, category group, freshness and source.
- The About text no longer says answers are "never written by hand" or that the country is revealed only on a win.

## 3. New features

- Scoring guide and in-game points feedback.
- Feedback delivery with an admin inbox ("Send waiting emails").
- Branded account emails, with an optional Send Email hook (`auth-email`).
- 164 new dataset questions waiting for review. They cover land borders (82), UN regions (20), lines of latitude and
  longitude (7), languages (9), currencies (3), dialling codes (8), energy and CO2 for 2024, plus population and economy.
- Freshness states (up to date, review due, outdated) and the stage vocabulary from the brief.
- Bulk approve, republish, reject or archive, with typed confirmation. A library audit lists stale questions, duplicates
  and unavailable sources.
- Add Question research: AI proposes, and the server checks every quoted sentence on the live page.
- Discovery jobs, a research review page, and the overview library stats.
- Point-budget-aware generator, `pnpm engine:simulate`, and the budget shown in the Question Algorithm explorer.

## 4. Database migrations

| Migration | What it does |
|---|---|
| `20261120000010_points_system.sql` | `continent_points_divisor` (4), `continent_starting_points()`, public `starting_points_info()` |
| `20261120000011_feedback_delivery.sql` | Delivery columns on `feedback`, `submit_feedback_v2`, delivery queue functions, admin feedback functions |
| `20261120000012_library_freshness.sql` | Freshness and review columns, stages, source availability, audit, mark reviewed, bulk review; outdated questions leave the generator pool |
| `20261120000013_discovery_jobs.sql` | Discovery jobs and items with limits and retries, candidate storage, research approval |

All are additive. No data is deleted, and existing attempts keep the starting points they began with.

## 5. New environment variables (Supabase Edge Function secrets only)

| Secret | Used by | Required |
|---|---|---|
| `RESEND_API_KEY` | `send-feedback`, `auth-email` | for any email |
| `FEEDBACK_RECIPIENT_EMAIL` | `send-feedback` | for feedback email |
| `FEEDBACK_FROM_EMAIL` | `send-feedback` | optional (default `onboarding@resend.dev`) |
| `FEEDBACK_CRON_SECRET` | `send-feedback` | optional, for scheduled retries |
| `SEND_EMAIL_HOOK_SECRET`, `AUTH_FROM_EMAIL` | `auth-email` | only for the optional hook |
| `ANTHROPIC_API_KEY` | `discovery-worker`, `discover-questions` | for research |
| `DISCOVERY_CRON_SECRET` | `discovery-worker` | optional, for scheduled jobs |

No new frontend (`VITE_`) variables. The recipient address is not in the repo, the frontend or any public response.

## 6. External integrations added

- **Resend** (email API) for feedback, and for account emails through the hook or Resend's SMTP.
- **Anthropic Claude API** (`claude-opus-5-5`, with web search and web fetch) for research and discovery.

Both are implemented and tested with stand-ins only. **Neither has been configured or called with real credentials, so
neither can be called working yet.**

## 7. Configuration you need to complete

1. Run `hosted-sql/batch3-update.sql` in the Supabase SQL Editor.
2. Sign up for Resend with your inbox address, then set `RESEND_API_KEY` and `FEEDBACK_RECIPIENT_EMAIL`, and deploy
   `send-feedback`. Without a domain, Resend only sends to your own address, which is enough for feedback.
3. Player account emails need a domain verified in Resend, then custom SMTP in Supabase Authentication. With `pages.dev`
   only, this waits. Paste the branded templates (`supabase/templates/`) at the same time.
4. For research: an Anthropic API key (paid), `ANTHROPIC_API_KEY`, and deploy `discovery-worker`.
5. In the Question Library, review the 164 library questions. Filter "Review due" and **Republish** the dataset questions
   so they use the refreshed data.

## 8. How discovery works

1. An admin types a topic in Add Question, or starts a job (description, optional category group, number of topics).
2. A batch job first asks Claude for distinct topics, skipping existing questions. Each topic becomes a research item.
   The daily limit (30), batch limit (20) and active-job limit (3) are in `game_config`. Items retry after 1, 5 and 30
   minutes, then stop.
3. For each topic Claude returns either:
   - a rule over one of the game's own dataset attributes (the database computes the countries), or
   - an evidence set: for each country, a page URL and a sentence copied from it.
4. The server fetches each page itself. It allows https only and blocks local or IP addresses, with a 10 s timeout and a
   3 MB cap. It then looks for the quoted sentence. A country is accepted only if its sentence is on the page and names
   it; the rest go to "Not confirmed".
5. The candidate is stored with its sources, quotes, check results and the model's ambiguities. Nothing is published.

## 9. Supported sources

- Game datasets: World Bank (population, GDP), UN Statistics Division (M49 regions), Natural Earth (geometry, area),
  mledoze/countries (borders, languages, currencies, dialling codes), Our World in Data (energy 2024, CO2 2024).
- Research: any public https page that Claude finds with web search, such as international organisations, governments,
  sports bodies, and official event or company pages. Only short quoted sentences are stored, never whole articles.

## 10. Verification and approval

- Dataset-rule candidates arrive as **Ready for review**, with countries computed by the database.
- AI evidence sets arrive as **Discovered**, labelled "Answers proposed by AI: check them". To approve one, every
  unconfirmed country must be kept or removed, the "I checked the sources" box must be ticked, and at least one answer
  must remain.
- Publishing always records who approved and when. Bulk approval only takes dataset-rule questions, and needs typed
  confirmation such as `APPROVE 12`.
- Freshness: a question is **Review due** when its dataset has a newer period, or when its review date has passed.
  **Republish** refreshes its answers from the latest data. A question is **Outdated** when a newer published question
  supersedes it: it leaves the pool but is never deleted.

## 11. Scoring in each mode

- **World:** 50 starting points.
- **Continents:** ceil(playable countries in the continent / 4), computed from the registry when a game starts: Europe
  11, Africa 14, Asia and Oceania 16, Americas 9.
- **Both modes:**
  - Each missed matching country costs 1 point, and each wrong selection costs 1. Correct selections are free.
  - Time never matters. There are no multipliers.
  - The server scores every round. At 0 points the game ends.
- **Engine:** a non-final round may match at most 75 countries in World (1.5 × 50), preferably 50, and at most the
  starting points in Continents.
  - A whole sequence is rejected if a typical simulated player is expected to lose more than 85% of the points. The
    typical player finds 85% of the matching countries and wrongly picks 2% of the others.
  - With the current 43-question pool, 60 simulated games per mode were generated:
    - World: 98% success, worst round 64 countries (95 before).
    - Continents: 100% success.
    - Expected points left for a typical player: World 11.6 of 50; Continents 2.2 to 3.8.
  - Simulated novices (65% recall) run out of points in every mode. That is a property of the starting points, not of
    the engine; see `docs/simulations/`.

## 12. Tests run (2026-11-20, local stack)

| Suite | Result |
|---|---|
| Unit | 75/75 |
| Database | 99/99 |
| End-to-end, desktop and mobile | 47 passed, 4 skipped (screenshot helpers only) |
| Lint and types | clean |

The hosted update file applied to a copy of the live schema, and running it again changed nothing. Details are in
`docs/TEST_COVERAGE.md`.

## 13. Known limitations

- **500 questions not reached.** The library has 43 published questions plus 164 waiting for review, about 207 dataset
  questions in all. I did not pad the count. Research and discovery can add more once the Anthropic key is set.
- **Geography is still the largest group** among the new questions, because 82 of them are border questions.
  Population and economy no longer dominate.
- **Email and AI are untested with real credentials** (see 6). Player account emails need a domain.
- **Review-due questions stay in play** until you republish them. Taking them out at once would leave too few questions
  to build a World challenge.
- **No Deno type-check.** Deno is not installed here, so the Edge Function entry files were not type-checked. Their
  logic is in shared modules that the unit tests cover.
- **Scheduled runs need setup.** Scheduled discovery and feedback retries need a cron entry you add (see DEPLOYMENT.md).

## 14. Deployment steps

1. Run `batch3-update.sql` in the SQL Editor. It is one transaction, and the check query at the end shows the result.
2. Merge `batch3` into `main`. Cloudflare Pages deploys it.
3. Set the secrets you want, and deploy `send-feedback` and `discovery-worker` (and `auth-email` only once you have a
   domain).
4. In the admin area, review and approve library questions, then republish the review-due ones.
