# Test inventory

Generated from the IDs at the start of each test title (`ENG-*`, `DB-*`, `E2E-*`).
Results on 2026-11-19 (local stack): unit 37/37, database 47/47, end-to-end 24/24 (desktop + mobile projects), all passing.

## Engine unit tests (Vitest, `pnpm test`)

| ID | What it checks |
|---|---|
| ENG-BIT-01 | set algebra and popcount |
| ENG-GEN-01 | generates a valid World challenge (8–10 rounds, final 5–8, ends with only the hidden country) |
| ENG-GEN-02 | generates valid Continent challenges (5–7 rounds) for every continent |
| ENG-GEN-03 | is deterministic for the same seed |
| ENG-GEN-04 | never selects Israel or a disabled entity as hidden; Israel is eliminated by a normal question |
| ENG-GEN-05 | rejects with a reason when no valid questions exist |
| ENG-GEN-06 | rejects when no hidden country can be preserved (no final question) |
| ENG-GEN-07 | questions with missing data for active countries are not used |
| ENG-GEN-08 | uses each question family at most once and respects category limits |
| ENG-GEN-09 | search is bounded (finishes within budget) |
| ENG-PRNG-01 | seeded rng is deterministic |
| ENG-PROG-01 | recovery window is today plus the previous six days |
| ENG-PROG-02 | timezone boundaries and DST |
| ENG-PROG-03 | cooldown: 12 hours, rules for starting and expiry at midnight |
| ENG-PROG-04 | slot unlock order |
| ENG-RULE-01 | numeric operators |
| ENG-RULE-02 | missing data is unknown, never false |
| ENG-RULE-03 | wrong types are unknown |
| ENG-RULE-04 | explicit sets dedupe and sort |
| ENG-SCORE-01 | correct costs 0, missed and incorrect cost 1 |
| ENG-SCORE-02 | rejects inactive or duplicate selections |
| ENG-SCORE-03 | points never go negative; exact zero |
| ENG-SCORE-04 | bands, accuracy and competitive score (time never used) |
| ENG-SNAP-01 | valid two-round snapshot |
| ENG-SNAP-02 | final question leaving more than one country |
| ENG-SNAP-03 | hidden country eliminated |
| ENG-SNAP-04 | Israel not eliminated / Israel hidden |
| ENG-SNAP-05 | final round pool too small / too large |
| ENG-SNAP-06 | question eliminating zero countries |
| ENG-SNAP-07 | all countries eliminated |
| ENG-SNAP-08 | difficulty progression |
| ENG-VAL-01 | a valid explicit question has no issues |
| ENG-VAL-02 | empty statement, bad category and difficulty |
| ENG-VAL-03 | duplicate, unknown and non-playable countries |
| ENG-VAL-04 | sources, period, leakage, name-based wording, completeness |
| ENG-VAL-05 | data-driven rules need a valid attribute, operator and value |
| ENG-VAL-06 | near-duplicate statements and identical answer sets are flagged |

## Database integration and security tests (Vitest against the local Supabase stack, `pnpm test:db`)

| ID | What it checks |
|---|---|
| DB-ARCH-01 | a missed challenge within the 7-day window starts as a recovery attempt |
| DB-ARCH-02 | a challenge older than seven days is rejected |
| DB-ARCH-03 | future challenges cannot be started |
| DB-ARCH-04 | calendar marks played dates; day detail shows personal results and block reasons |
| DB-ARCH-05 | an unfinished attempt can be resumed even after its date leaves the window |
| DB-CHAL-01 | the server recomputes and accepts a valid challenge |
| DB-CHAL-02 | tampered challenges are rejected: wrong hidden, Israel hidden, missing final round, reordered difficulty |
| DB-CHAL-03 | schedules hold at most three challenges and published days with attempts cannot be unpublished |
| DB-CHAL-04 | a question edited after publication does not change existing challenges |
| DB-CONN-01 | a submission whose client disconnects mid-transaction leaves no partial state |
| DB-GAME-01 | start returns round 1 without revealing the hidden country or future rounds |
| DB-GAME-02 | perfect play wins with 100 points and reveals the hidden country; slot 2 unlocks immediately |
| DB-GAME-03 | scoring: missed and incorrect cost 1 each, correct costs 0, all matching countries are eliminated |
| DB-GAME-04 | a player loses when points reach exactly zero, and a 12-hour cooldown starts |
| DB-GAME-05 | losing starts a cooldown that blocks every new official start, including archive dates |
| DB-GAME-06 | winning the last challenge of the date starts the cooldown |
| DB-GAME-07 | slot order is enforced |
| DB-GAME-08 | duplicate request ids replay the stored result without rescoring; repeated and out-of-order rounds are rejected |
| DB-GAME-09 | tampered selections are rejected: eliminated, disabled, unknown or duplicate ids |
| DB-GAME-10 | submitting to a finished attempt is rejected |
| DB-GAME-11 | simultaneous submissions from two tabs: exactly one is scored |
| DB-GAME-12 | refresh mid-round / reconnect: start_attempt resumes the same attempt instead of creating a second one |
| DB-GAME-13 | only one official attempt can be in progress at a time |
| DB-QST-01 | seed publishes every automatically verified question; fixture and pending stay unpublished |
| DB-QST-02 | SQL rule resolution equals the TypeScript engine for every seed question |
| DB-QST-03 | missing data is reported as unknown, never as a non-match |
| DB-QST-04 | admin can create, validate, verify and publish a new question; editing creates a new version and preserves the old one |
| DB-QST-05 | validation rejects bad questions (empty statement, bad difficulty, unknown country, missing source, high leakage, name-based) |
| DB-QST-06 | fixtures and unverified disputed questions can never be published |
| DB-QST-07 | automatic verification can only be set by the system |
| DB-REG-01 | has exactly 195 playable entities: 193 UN members + Holy See + Palestine |
| DB-REG-02 | Kosovo and Western Sahara are present on the map but not playable |
| DB-REG-03 | Holy See maps to Vatican geometry and Palestine to PSX |
| DB-REG-04 | every playable country has exactly one continent; constraint rejects a playable row without one |
| DB-REG-05 | anon can read the registry but not facts |
| DB-SEC-01 | players cannot read answers, hidden countries, facts or other players data |
| DB-SEC-02 | a player cannot access another player attempt by id |
| DB-SEC-03 | players cannot write scores, attempts, roles or questions directly |
| DB-SEC-04 | ordinary players cannot call admin RPCs |
| DB-SEC-05 | anonymous users cannot use gameplay RPCs |
| DB-SEC-06 | analytics: only allow-listed events, bounded props, rate limited |
| DB-SEC-07 | challenge snapshots are immutable |
| DB-SEC-08 | leaderboard exposes display names and totals only |
| DB-SEC-09 | category management is admin-only and validated |
| DB-TZ-01 | player_today follows the stored timezone (UTC+14 vs UTC-11 differ by a day) |
| DB-TZ-02 | invalid timezones are rejected and changes are limited to once per 24 hours |
| DB-TZ-03 | DST zones resolve dates correctly around transitions |

## Browser end-to-end tests (Playwright, `pnpm exec playwright test`)

| ID | What it checks |
|---|---|
| E2E-01 | landing page for guests and How to Play modal |
| E2E-02 | registration creates an account and shows today’s challenges |
| E2E-03 | wrong password shows an error and stays on login |
| E2E-04 | protected routes redirect to login and return afterwards |
| E2E-05 | session persists across reload and logout clears it |
| E2E-06 | map loads and a map click selects the same country as the list |
| E2E-07 | search the list and select a country |
| E2E-08 | a perfect round costs no points and eliminates the matches |
| E2E-09 | mistakes cost one point each (missed + wrong) |
| E2E-10 | submitting nothing asks for confirmation |
| E2E-11 | non-playable entities explain why |
| E2E-12 | progress survives a reload (resume) |
| E2E-13 | a network failure keeps the selection and retry succeeds once |
| E2E-14 | winning reveals the hidden country, unlocks the next challenge and appears on the leaderboard |
| E2E-15 | the hidden country never reaches the browser before a win |
| E2E-16 | losing ends the game without revealing the country and starts a cooldown |
| E2E-17 | archive: calendar shows recoverable days and a past challenge can be started as recovery |
| E2E-18 | expired dates are view-only |
| E2E-19 | switching to Arabic flips to RTL, translates the UI and persists |
| E2E-20 | every supported language renders the landing page without missing keys |
| E2E-21 | players cannot open the admin area (UI guard) and admin RPCs refuse them |
| E2E-22 | admin: create a question, preview its answer set, and generate a challenge preview |
| E2E-23 | mobile: list drawer opens, selection works, and the map stays usable |
| E2E-24 | the question stays hidden until the map loads, and a failed map can be retried |

## Not covered by automated tests

- Visual quality of the map and share card is checked by screenshots (`SHOTS_DIR=... pnpm exec playwright test e2e/screens.spec.ts`), not by assertions.
- The hosted Supabase project and Cloudflare deployment are not exercised by the suites; they run against the local stack.
- Real email delivery (sign-up confirmation) is not tested; the local stack auto-confirms.
- Load and performance under many concurrent players is not tested.
