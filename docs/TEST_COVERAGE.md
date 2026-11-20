# Test coverage

Every automated test has an ID at the start of its title. This file lists them all, with the latest results.
No line-coverage percentage is measured or claimed.

## Latest results (2026-11-19, local stack, branch `identity-upgrade`)

| Suite | Command | Runs against | Result |
|---|---|---|---|
| Unit: engine | `pnpm test` | Pure TypeScript (`src/lib/engine`) | 44/44 passed |
| Unit: translations | `pnpm test` | The six locale files | 10/10 passed (key and placeholder parity, 5 languages × 2 checks) |
| Database | `pnpm test:db` | Local Postgres 16 + Supabase Auth + PostgREST | 71/71 passed (twice in a row, then again after applying the hosted migration-9 file to a migration-8 database) |
| End-to-end, desktop | `pnpm exec playwright test --project desktop --trace off` | Production build (`vite preview`, `VITE_E2E_HOOKS=1`) + local stack, freshly reset database | 39 passed, 0 failed, 4 skipped |
| End-to-end, mobile | `pnpm exec playwright test --project mobile --trace off` | Pixel 7 emulation | 2/2 passed |
| Lint, types | `pnpm lint`, `npx tsc -b` | | clean |

Notes on this run, stated exactly:

- The first full end-to-end run had 28 passes and 11 failures. All 11 came from intended design changes that the tests had not caught up with: the new lobby headline and How to Play text, flag-sprite tooltips (no `<img>`), the dedicated WIN/LOSS screen (no round dialog after the last round, new button ids), sound on by default, the hidden country revealed after a loss, and Greenland now sitting under the floating question card (the test pans the map first). The tests were updated to the new behaviour; no assertion about game rules was loosened.
- Two failures were test-environment problems, fixed in the tests: DB-CHAL-04 left a seed question as a draft on every run (it now restores it), and E2E-44 counted every attempt in the database while other tests ran in parallel (it now counts only its own admin's rows). E2E-14's leaderboard check failed on a long-used database with more than 50 tied players; it passes on a freshly reset database.
- Resetting the database found one real bug, fixed in migration 9: on a fresh database the seed inserts categories after the migrations, so they were not mapped into groups. A default-group trigger now maps them whenever they are inserted.
- The 4 skipped tests are screenshot helpers (`e2e/screens.spec.ts`, `e2e/dev/visual.spec.ts`, `e2e/dev/admin-tour.spec.ts`) that run only when `SHOTS_DIR` is set. They have no assertions. No test is skipped, disabled or quarantined to make the suite pass.
- The production build was run with `VITE_E2E_HOOKS=1` for the end-to-end tests; `pnpm audit` was not re-run for this upgrade (only font packages were added).

## Unit tests (Vitest, `pnpm test`)

| ID | What it checks | File |
|---|---|---|
| ENG-BIT-01 | set algebra and popcount | `tests/unit/engine.test.ts` |
| ENG-RULE-01 | numeric operators | `tests/unit/engine.test.ts` |
| ENG-RULE-02 | missing data is unknown, never false | `tests/unit/engine.test.ts` |
| ENG-RULE-03 | wrong types are unknown | `tests/unit/engine.test.ts` |
| ENG-RULE-04 | explicit sets dedupe and sort | `tests/unit/engine.test.ts` |
| ENG-VAL-01 | a valid explicit question has no issues | `tests/unit/engine.test.ts` |
| ENG-VAL-02 | empty statement, bad category and difficulty | `tests/unit/engine.test.ts` |
| ENG-VAL-03 | duplicate, unknown and non-playable countries | `tests/unit/engine.test.ts` |
| ENG-VAL-04 | sources, period, leakage, name-based wording, completeness | `tests/unit/engine.test.ts` |
| ENG-VAL-05 | data-driven rules need a valid attribute, operator and value | `tests/unit/engine.test.ts` |
| ENG-VAL-06 | near-duplicate statements and identical answer sets are flagged | `tests/unit/engine.test.ts` |
| ENG-GEN-01 | generates a valid World challenge (8–10 rounds, final 5–8, ends with only the hidden country) | `tests/unit/engine.test.ts` |
| ENG-GEN-02 | generates valid Continent challenges (5–7 rounds) for every continent | `tests/unit/engine.test.ts` |
| ENG-GEN-03 | is deterministic for the same seed | `tests/unit/engine.test.ts` |
| ENG-GEN-04 | never selects Israel or a disabled entity as hidden; Israel is eliminated by a normal question | `tests/unit/engine.test.ts` |
| ENG-GEN-05 | rejects with a reason when no valid questions exist | `tests/unit/engine.test.ts` |
| ENG-GEN-06 | rejects when no hidden country can be preserved (no final question) | `tests/unit/engine.test.ts` |
| ENG-GEN-07 | questions with missing data for active countries are not used | `tests/unit/engine.test.ts` |
| ENG-GEN-08 | uses each question family at most once and respects category limits | `tests/unit/engine.test.ts` |
| ENG-GEN-09 | search is bounded (finishes within budget) | `tests/unit/engine.test.ts` |
| ENG-SNAP-01 | valid two-round snapshot | `tests/unit/engine.test.ts` |
| ENG-SNAP-02 | final question leaving more than one country | `tests/unit/engine.test.ts` |
| ENG-SNAP-03 | hidden country eliminated | `tests/unit/engine.test.ts` |
| ENG-SNAP-04 | Israel not eliminated / Israel hidden | `tests/unit/engine.test.ts` |
| ENG-SNAP-05 | final round pool too small / too large | `tests/unit/engine.test.ts` |
| ENG-SNAP-06 | question eliminating zero countries | `tests/unit/engine.test.ts` |
| ENG-SNAP-07 | all countries eliminated | `tests/unit/engine.test.ts` |
| ENG-SNAP-08 | difficulty progression | `tests/unit/engine.test.ts` |
| ENG-SCORE-01 | correct costs 0, missed and incorrect cost 1 | `tests/unit/engine.test.ts` |
| ENG-SCORE-02 | rejects inactive or duplicate selections | `tests/unit/engine.test.ts` |
| ENG-SCORE-03 | points never go negative; exact zero | `tests/unit/engine.test.ts` |
| ENG-SCORE-04 | bands, accuracy and competitive score (time never used) | `tests/unit/engine.test.ts` |
| UNIT-SCORE-10 | starting points are 50 for World and 25 for Continents; band floors scale | `tests/unit/engine.test.ts` |
| UNIT-SCORE-11 | the final round must leave exactly one country | `tests/unit/engine.test.ts` |
| ENG-PROG-01 | recovery window is today plus the previous six days | `tests/unit/engine.test.ts` |
| ENG-PROG-02 | timezone boundaries and DST | `tests/unit/engine.test.ts` |
| ENG-PROG-03 | cooldown: 12 hours, rules for starting and expiry at midnight | `tests/unit/engine.test.ts` |
| ENG-PROG-04 | slot unlock order | `tests/unit/engine.test.ts` |
| ENG-PRNG-01 | seeded rng is deterministic | `tests/unit/engine.test.ts` |
| UNIT-I18N-01 | each language has every English key | `tests/unit/i18n.test.ts` |
| UNIT-I18N-02 | each language keeps the placeholders of each English string | `tests/unit/i18n.test.ts` |
| ENG-TRACE-01 | a trace replays the chosen sequence with eligible and rejected questions and reasons | `tests/unit/engine.test.ts` |
| ENG-TRACE-02 | tracing does not change the result | `tests/unit/engine.test.ts` |
| ENG-PREF-01 | difficulty range, fixed rounds and an excluded group are respected; hard rules still hold | `tests/unit/engine.test.ts` |
| ENG-PREF-02 | rounds outside the mode range are clamped, never broken | `tests/unit/engine.test.ts` |
| ENG-VAR-01 | with category groups, repeated groups are penalised in sequence scoring | `tests/unit/engine.test.ts` |

## Database integration and security tests (Vitest against the local stack, `pnpm test:db`)

| ID | What it checks | File |
|---|---|---|
| DB-GAME-01 | start returns round 1 without revealing the hidden country or future rounds | `supabase/tests/gameplay.test.ts` |
| DB-GAME-02 | perfect World play wins with all 50 points and reveals the hidden country; slot 2 unlocks immediately | `supabase/tests/gameplay.test.ts` |
| DB-GAME-03 | scoring: missed and incorrect cost 1 each, correct costs 0, all matching countries are eliminated | `supabase/tests/gameplay.test.ts` |
| DB-GAME-04 | a player loses when points reach exactly zero, and a 12-hour cooldown starts | `supabase/tests/gameplay.test.ts` |
| DB-GAME-05 | losing starts a cooldown that blocks every new official start, including archive dates | `supabase/tests/gameplay.test.ts` |
| DB-GAME-06 | winning the last challenge of the date starts the cooldown | `supabase/tests/gameplay.test.ts` |
| DB-GAME-07 | slot order is enforced | `supabase/tests/gameplay.test.ts` |
| DB-GAME-08 | duplicate request ids replay the stored result without rescoring; repeated and out-of-order rounds are rejected | `supabase/tests/gameplay.test.ts` |
| DB-GAME-09 | tampered selections are rejected: eliminated, disabled, unknown or duplicate ids | `supabase/tests/gameplay.test.ts` |
| DB-GAME-10 | submitting to a finished attempt is rejected | `supabase/tests/gameplay.test.ts` |
| DB-GAME-11 | simultaneous submissions from two tabs: exactly one is scored | `supabase/tests/gameplay.test.ts` |
| DB-GAME-12 | refresh mid-round / reconnect: start_attempt resumes the same attempt instead of creating a second one | `supabase/tests/gameplay.test.ts` |
| DB-GAME-13 | only one official attempt can be in progress at a time | `supabase/tests/gameplay.test.ts` |
| DB-ARCH-01 | a missed challenge within the 7-day window starts as a recovery attempt | `supabase/tests/gameplay.test.ts` |
| DB-ARCH-02 | a challenge older than seven days is rejected | `supabase/tests/gameplay.test.ts` |
| DB-ARCH-03 | future challenges cannot be started | `supabase/tests/gameplay.test.ts` |
| DB-ARCH-04 | calendar marks played dates; day detail shows personal results and block reasons | `supabase/tests/gameplay.test.ts` |
| DB-ARCH-05 | an unfinished attempt can be resumed even after its date leaves the window | `supabase/tests/gameplay.test.ts` |
| DB-TZ-01 | player_today follows the stored timezone (UTC+14 vs UTC-11 differ by a day) | `supabase/tests/gameplay.test.ts` |
| DB-TZ-02 | invalid timezones are rejected and changes are limited to once per 24 hours | `supabase/tests/gameplay.test.ts` |
| DB-TZ-03 | DST zones resolve dates correctly around transitions | `supabase/tests/gameplay.test.ts` |
| DB-SEC-01 | players cannot read answers, hidden countries, facts or other players data | `supabase/tests/gameplay.test.ts` |
| DB-SEC-02 | a player cannot access another player attempt by id | `supabase/tests/gameplay.test.ts` |
| DB-SEC-03 | players cannot write scores, attempts, roles or questions directly | `supabase/tests/gameplay.test.ts` |
| DB-SEC-04 | ordinary players cannot call admin RPCs | `supabase/tests/gameplay.test.ts` |
| DB-SEC-05 | anonymous users cannot use gameplay RPCs | `supabase/tests/gameplay.test.ts` |
| DB-SEC-06 | analytics: only allow-listed events, bounded props, rate limited | `supabase/tests/gameplay.test.ts` |
| DB-SEC-07 | challenge snapshots are immutable | `supabase/tests/gameplay.test.ts` |
| DB-SEC-09 | category management is admin-only and validated | `supabase/tests/gameplay.test.ts` |
| DB-SEC-08 | leaderboard exposes display names and totals only | `supabase/tests/gameplay.test.ts` |
| DB-CHAL-01 | the server recomputes and accepts a valid challenge | `supabase/tests/gameplay.test.ts` |
| DB-CHAL-02 | tampered challenges are rejected: wrong hidden, Israel hidden, missing final round, reordered difficulty | `supabase/tests/gameplay.test.ts` |
| DB-CHAL-03 | schedules hold at most three challenges and published days with attempts cannot be unpublished | `supabase/tests/gameplay.test.ts` |
| DB-CHAL-04 | a question edited after publication does not change existing challenges | `supabase/tests/gameplay.test.ts` |
| DB-CONN-01 | a submission whose client disconnects mid-transaction leaves no partial state | `supabase/tests/gameplay.test.ts` |
| DB-RULE-01 | World challenges start with 50 points and Continents challenges with 25 (server decides) | `supabase/tests/redesign.test.ts` |
| DB-RULE-02 | a final round that leaves zero or several countries is rejected without recording or deducting anything | `supabase/tests/redesign.test.ts` |
| DB-RULE-03 | leaving a single wrong country in the final round loses even with points left, and reveals the hidden country only after the loss | `supabase/tests/redesign.test.ts` |
| DB-RULE-04 | World progression: Challenge 2 unlocks only after a win; a loss locks the rest of that day and starts the cooldown | `supabase/tests/redesign.test.ts` |
| DB-RULE-05 | Continents Mode is unlimited, has no cooldown, and is not blocked by the World cooldown | `supabase/tests/redesign.test.ts` |
| DB-RULE-06 | an unfinished continent game resumes for the same continent and blocks a different one | `supabase/tests/redesign.test.ts` |
| DB-RULE-07 | simultaneous starts create one attempt only | `supabase/tests/redesign.test.ts` |
| DB-RULE-08 | clients cannot set starting points, scores or kinds directly | `supabase/tests/redesign.test.ts` |
| DB-GUEST-01 | a guest can play World and Continents, and is named "Guest …" | `supabase/tests/redesign.test.ts` |
| DB-GUEST-02 | the sign-in reminder is due after the first completed challenge, then every 3 more after "Later"; never for accounts | `supabase/tests/redesign.test.ts` |
| DB-GUEST-03 | signing in moves guest progress to the account without duplicates and keeps the later cooldown | `supabase/tests/redesign.test.ts` |
| DB-GUEST-04 | claim tokens cannot be guessed, reused by others or used after expiry | `supabase/tests/redesign.test.ts` |
| DB-REP-01 | players can report a submitted round; input is validated and duplicates are refused | `supabase/tests/redesign.test.ts` |
| DB-REP-02 | only admins can read and review reports, and reviewing never changes the question | `supabase/tests/redesign.test.ts` |
| DB-REP-03 | feedback is stored for admins only and validated | `supabase/tests/redesign.test.ts` |
| DB-SRC-01 | player-facing source links never point at code repositories | `supabase/tests/redesign.test.ts` |
| DB-REG-01 | has exactly 195 playable entities: 193 UN members + Holy See + Palestine | `supabase/tests/registry-questions.test.ts` |
| DB-REG-02 | Kosovo and Western Sahara are present on the map but not playable | `supabase/tests/registry-questions.test.ts` |
| DB-REG-03 | Holy See maps to Vatican geometry and Palestine to PSX | `supabase/tests/registry-questions.test.ts` |
| DB-REG-04 | every playable country has exactly one continent; constraint rejects a playable row without one | `supabase/tests/registry-questions.test.ts` |
| DB-REG-05 | anon can read the registry but not facts | `supabase/tests/registry-questions.test.ts` |
| DB-QST-01 | seed publishes every automatically verified question; fixture and pending stay unpublished | `supabase/tests/registry-questions.test.ts` |
| DB-QST-02 | SQL rule resolution equals the TypeScript engine for every seed question | `supabase/tests/registry-questions.test.ts` |
| DB-QST-03 | missing data is reported as unknown, never as a non-match | `supabase/tests/registry-questions.test.ts` |
| DB-QST-04 | admin can create, validate, verify and publish a new question; editing creates a new version and preserves the old one | `supabase/tests/registry-questions.test.ts` |
| DB-QST-05 | validation rejects bad questions (empty statement, bad difficulty, unknown country, missing source, high leakage, name-based) | `supabase/tests/registry-questions.test.ts` |
| DB-QST-06 | fixtures and unverified disputed questions can never be published | `supabase/tests/registry-questions.test.ts` |
| DB-QST-07 | automatic verification can only be set by the system | `supabase/tests/registry-questions.test.ts` |
| DB-QI-01 | players cannot use the new admin functions or read evidence and topics | `supabase/tests/question-intel.test.ts` |
| DB-QI-02 | every category belongs to a group, old category ids are kept, and seeded topics carry no answers | `supabase/tests/question-intel.test.ts` |
| DB-QI-03 | an AI candidate needs verification, evidence and complete answers before an admin can approve it | `supabase/tests/question-intel.test.ts` |
| DB-QI-04 | rejecting or flagging needs a note; "AI discovered" and "published" cannot be set by hand | `supabase/tests/question-intel.test.ts` |
| DB-QI-05 | evidence is validated and only soft-deleted (history kept) | `supabase/tests/question-intel.test.ts` |
| DB-QI-06 | a disabled category or group leaves the generator pool; published versions are untouched | `supabase/tests/question-intel.test.ts` |
| DB-QI-07 | the library lists answer sets for search by country (admins only) | `supabase/tests/question-intel.test.ts` |
| DB-QI-08 | theme and audio analytics events are accepted | `supabase/tests/question-intel.test.ts` |

## Browser end-to-end tests (Playwright)

| ID | What it checks | File |
|---|---|---|
| E2E-21 | players cannot open the admin area (UI guard) and admin RPCs refuse them | `e2e/admin.spec.ts` |
| E2E-22 | admin: create a question, preview its answer set, and generate a challenge preview | `e2e/admin.spec.ts` |
| E2E-01 | lobby: headline, four actions, no navbar, footer and the How to Play modal | `e2e/auth.spec.ts` |
| E2E-02 | registration creates an account and returns to the lobby with today’s challenges | `e2e/auth.spec.ts` |
| E2E-03 | wrong password shows an error and stays on login | `e2e/auth.spec.ts` |
| E2E-04 | account-only routes redirect to login and return afterwards | `e2e/auth.spec.ts` |
| E2E-05 | session persists across reload and logout clears it | `e2e/auth.spec.ts` |
| E2E-06 | map loads; a map click selects the same country as the list; the map tooltip shows flag and name | `e2e/gameplay.spec.ts` |
| E2E-24 | the question stays hidden until the map loads, and a failed map can be retried | `e2e/gameplay.spec.ts` |
| E2E-07 | the Remaining Countries list: two columns with flags, search, select and clear | `e2e/gameplay.spec.ts` |
| E2E-08 | a perfect round costs no points; eliminated countries leave the list | `e2e/gameplay.spec.ts` |
| E2E-09 | mistakes cost one point each (missed + wrong), shown in a centered round modal | `e2e/gameplay.spec.ts` |
| E2E-10 | Eliminate Selected is disabled until something is selected | `e2e/gameplay.spec.ts` |
| E2E-11 | non-playable entities explain why when clicked on the map | `e2e/gameplay.spec.ts` |
| E2E-12 | progress survives a reload (resume) | `e2e/gameplay.spec.ts` |
| E2E-13 | a network failure keeps the selection and retry succeeds once | `e2e/gameplay.spec.ts` |
| E2E-25 | HUD: mode, round, a running timer, remaining countries and points | `e2e/gameplay.spec.ts` |
| E2E-26 | the final round must leave exactly one country; an invalid selection is not recorded or penalised | `e2e/gameplay.spec.ts` |
| E2E-27 | "Should something else count?" sends a report from the round modal | `e2e/gameplay.spec.ts` |
| E2E-28 | a first-time visitor plays as a guest without signing up | `e2e/guest.spec.ts` |
| E2E-29 | guests see "Save your progress" before the next challenge, never mid-game; Later starts the game | `e2e/guest.spec.ts` |
| E2E-30 | signing up after playing as a guest keeps the guest’s games | `e2e/guest.spec.ts` |
| E2E-31 | Continents: pick a continent, 25 points, unlimited and no cooldown | `e2e/guest.spec.ts` |
| E2E-32 | lobby map: pan/zoom controls and a hover tooltip with flag and name | `e2e/guest.spec.ts` |
| E2E-33 | sound toggle and the typing question respect the player | `e2e/guest.spec.ts` |
| E2E-34 | admins review question reports from the moderation queue | `e2e/guest.spec.ts` |
| E2E-19 | switching to Arabic flips to RTL, translates the UI and persists | `e2e/i18n.spec.ts` |
| E2E-20 | every supported language renders the lobby and the game without missing keys | `e2e/i18n.spec.ts` |
| E2E-23 | mobile: list drawer opens, selection works, and the map stays usable | `e2e/mobile.spec.ts` |
| E2E-35 | mobile lobby: actions and map fit the screen; modals are centered | `e2e/mobile.spec.ts` |
| E2E-14 | winning reveals the hidden country, unlocks the next challenge and appears on the leaderboard | `e2e/progression.spec.ts` |
| E2E-15 | the hidden country never reaches the browser before a win | `e2e/progression.spec.ts` |
| E2E-16 | losing ends the game, reveals the country only after the end, and starts a cooldown | `e2e/progression.spec.ts` |
| E2E-17 | archive modal: calendar shows recoverable days and a past challenge can be started as recovery | `e2e/progression.spec.ts` |
| E2E-18 | expired dates are view-only | `e2e/progression.spec.ts` |
| E2E-40 | admin: ten sections, each opens with What / How / What can I do, and honest status labels | `e2e/admin-intel.spec.ts` |
| E2E-41 | admin: author an explicit-set question; saving never publishes; verification needs evidence; approval publishes | `e2e/admin-intel.spec.ts` |
| E2E-42 | admin: library search by country and status filter | `e2e/admin-intel.spec.ts` |
| E2E-43 | admin: discovery topics are ideas without answers; AI shows "not configured"; a hand-made candidate is a draft | `e2e/admin-intel.spec.ts` |
| E2E-44 | admin: the algorithm explorer explains a simulated sequence and changes nothing | `e2e/admin-intel.spec.ts` |
| E2E-45 | admin: disabling a category removes its questions from the generator pool (and back) | `e2e/admin-intel.spec.ts` |

## Manual checks (not automated)

- **Pacific wrapping** (`node scripts/dev/pacific-check.mjs`, 2026-11-19): the lobby map draws a continuous Pacific (Asia, Oceania and the Americas side by side). After dragging the map west, hovering New Zealand, Australia, Japan and Papua New Guinea showed the right names, and no console errors were logged. Clicking a country on a repeated world copy during a game was not tested. Selection uses one feature state per country, which MapLibre draws on every copy.
- **Lobby load time**: see [PERFORMANCE.md](PERFORMANCE.md).
- **Screenshots** of the lobby and the play screen were reviewed by eye at desktop and phone sizes (`scripts/dev/shot.mjs`).

## Not covered by automated tests

- **Google sign-in.** It needs a Google OAuth client configured in Supabase, which this project does not have yet. The button and the guest-progress hand-over are tested with email sign-up instead (E2E-30, DB-GUEST-03).
- **Hosted deployment.** The suites run against the local stack, not the hosted Supabase project or Cloudflare Pages.
- **Real email delivery.** The local stack confirms sign-ups automatically.
- **Load.** There is no test with many concurrent players.
- **Visual quality** of the map, flags and share card is reviewed through screenshots, not assertions.
- **Sound.** E2E-33 checks the mute toggle and its saved setting, not the audio itself. Music, effects and crossfades have not been verified by an automated test or by ear in this environment.
- **AI discovery against the real API.** No key is configured, so only the "not configured" path is tested (E2E-43).
- **Light and dark map palettes** are reviewed through screenshots (admin tour and visual helpers), not assertions.
