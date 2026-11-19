# Project status: gameplay, guest mode and rules redesign

> **Update 2026-11-19:** the redesign below was merged and deployed. The later identity, audio and question-intelligence upgrade is reported in [IDENTITY_UPGRADE_REPORT.md](IDENTITY_UPGRADE_REPORT.md) (branch `identity-upgrade`, not merged yet). Where the two differ, for example the hidden country now being revealed after a loss, the upgrade report is current.

Status on 2026-11-19. Work is on the `redesign` branch (commits `2b237b4`, `e46e537`, `ffe50fd` and the docs commit). It is **not merged and not deployed**: `main` deploys automatically, and the hosted database must be upgraded first (see [DEPLOYMENT.md](DEPLOYMENT.md)).

Labels used below:

- **Tested**: implemented and covered by passing automated tests (IDs in [TEST_COVERAGE.md](TEST_COVERAGE.md)).
- **Implemented, not fully tested**: built and checked by hand or in part, without full automated coverage.
- **Partial**: some of it is missing.
- **Not implemented**.
- **Blocked**: needs a credential or a setting only the owner can provide.

## Definition of done, item by item

| Area | Item | Status | Evidence |
|---|---|---|---|
| Homepage | No conventional navbar; compact top-right controls | Tested | E2E-01 |
| | Clean lobby with headline and four actions | Tested | E2E-01, E2E-35 |
| | Interactive map (pan, zoom, hover flag and name) | Tested | E2E-32, manual Pacific check |
| | Archive modal | Tested | E2E-17, E2E-18 |
| | How to Play modal | Tested | E2E-01 |
| | Continent selection | Tested | E2E-31 |
| | Footer links | Tested (About, Rules, Scoring, Leaderboard, Feedback, Contact) | E2E-01. No Blog link, because there is no blog |
| | Sign-in and language controls | Tested | E2E-02, E2E-19 |
| Guests | Play without registering | Tested | E2E-28, DB-GUEST-01 |
| | Guest progress persists (reload, same browser) | Tested | E2E-28, E2E-30; resume after reload is E2E-12 |
| | Guests can finish challenges | Tested | DB-GUEST-01, E2E-29 |
| | Reminder at the right times; Later works | Tested | DB-GUEST-02, E2E-29 |
| | Google sign-in | **Blocked**: implemented, needs a Google OAuth client in Supabase | Button shows "not available" until configured |
| | Guest-to-account linking keeps progress | Tested with email sign-up | E2E-30, DB-GUEST-03, DB-GUEST-04 |
| | Cooldown cannot be bypassed | Tested | DB-GAME-05, DB-RULE-04, DB-GUEST-03 |
| World mode | 50 starting points | Tested | DB-RULE-01, UNIT-SCORE-10 |
| | Three sequential challenges, unlock on a win | Tested | DB-RULE-04, E2E-14 |
| | Loss blocks the rest of the day and starts the cooldown | Tested | DB-RULE-04, E2E-16 |
| | Cooldown after the third win | Tested | DB-GAME-06 |
| | Server enforces all of it | Tested | DB-RULE-08, DB-SEC-03 |
| Continents | Four options, correct continent, 25 points, unlimited, no World cooldown | Tested | DB-RULE-05, DB-RULE-06, E2E-31 |
| Gameplay | HUD and timer | Tested | E2E-25 |
| | Typing question animation | Implemented, not fully tested | E2E-33 checks the text appears; the animation itself is checked by eye |
| | Sound can be muted | Tested (toggle and saved setting) | E2E-33. The audio itself is not asserted |
| | Two-column list with flags | Tested | E2E-07 |
| | Map tooltips | Tested | E2E-06, E2E-32 |
| | Map and list stay in sync | Tested | E2E-06 |
| | Eliminate Selected and Clear Selection | Tested | E2E-07, E2E-10 |
| | Remaining countries shown correctly | Tested | E2E-08, E2E-25 |
| Final round | Exactly one country; popup; no deduction | Tested | DB-RULE-02, E2E-26, UNIT-SCORE-11 |
| | A win reveals the hidden country | Tested | DB-GAME-02, E2E-14 |
| | A wrong final country cannot win | Tested | DB-RULE-03 |
| Results | Centered round result modal | Tested | E2E-09 |
| | Correct, missed and incorrect shown | Tested | E2E-09 |
| | Expandable round-by-round details | Implemented, not fully tested | Checked in screenshots; no assertion opens every round |
| | Existing results kept | Tested on a local copy of the hosted schema | Hosted update trial (old attempt kept, 100-point start preserved) |
| Sources and reports | Sources link to publishers' sites; no repository links; no made-up links | Tested | DB-SRC-01 |
| | Report modal, storage, admin review, no answer changes | Tested | E2E-27, E2E-34, DB-REP-01…03 |
| Map | Pacific continuity | Implemented, not fully tested | Manual check: continuous Pacific, correct hover after dragging across the date line |
| | New Zealand and Kiribati interaction | Implemented, not fully tested | New Zealand hover confirmed by hand. Kiribati was not clicked in an automated test |
| | No duplicate list entries | Implemented, not fully tested | The list is built from the registry, one entry per country; world copies do not add entries. Not asserted directly |
| | Feature state in sync across world copies | Implemented, not fully tested | One feature state per country is drawn on every copy by MapLibre; not asserted |
| Quality | Existing and new tests run | Tested | See below |
| | Production build | Passes | `pnpm build` |
| | No critical console errors | Checked on the lobby only | The manual Pacific check logged no errors |
| | Security issues reported | Done | [SECURITY_REVIEW.md](SECURITY_REVIEW.md) |
| | Documentation updated | Done | This folder |
| | Deployment status reported | Done | Not deployed; see below |

## Final report

1. **Summary.** The game was redesigned into a lobby-first experience with guest play, new rules (50/25 points, win-to-unlock, exactly one country in the final round, unlimited Continents), a new game screen, player reports and Pacific wrapping. All rules are enforced in SQL. Six languages are kept.
2. **Homepage.** No navbar. Logo on the left; sound, language and account menu on the right. Headline "How well do you know the world?", a daily status strip with the cooldown countdown, Play Daily Challenge, Play Continents, View Archive and How to Play, an explore-only world map, and a footer.
3. **Gameplay UI.** HUD (mode, round, timer, remaining countries, points), a typing question that waits for the map, a two-column remaining-countries list with real flags, a bottom-center action bar (Eliminate Selected, Clear Selection), a centered round result modal and a phone list drawer.
4. **Guests.** Supabase anonymous sign-in on the first visit. Guests are real users, so every server rule applies. Account-only pages (profile, admin) exclude them.
5. **Google OAuth.** The button and the redirect flow are implemented. **Blocked** until a Google OAuth client is added in Supabase. Not tested.
6. **Sign-in reminder.** "Save your progress" with the exact text from the spec. Shown before starting a game after a guest's first finished game, then after 3 more following each Later. Never mid-game, never for accounts, never ahead of a cooldown.
7. **World progression.** 3 World challenges a day. The next unlocks only after a win. A loss locks the day and starts a 12-hour cooldown, as does winning Challenge 3.
8. **Continents.** Four groups, 25 points, unlimited, no cooldown, one game in progress at a time. Challenges come from a published pool, least-played first.
9. **Scoring.** 50 (World) and 25 (Continents) starting points, 1 point per miss or wrong pick, score = points left on a win. Bands use the share of points kept.
10. **Final round.** Must leave exactly one country. Otherwise a dialog explains and nothing is recorded or deducted (checked in the browser and on the server). Leaving the wrong country is a loss.
11. **Timer.** Counts from the attempt's server start time, corrected for the difference between the server and browser clocks, so a reload or resume continues from the right time. Time never affects the score.
12. **Map wrapping.** World copies are on. Framing a group that crosses the date line uses the tighter wrapped bounds. Tooltips follow the pointer on every copy.
13. **Source links.** Our World in Data links now point at its topic pages. Repository-only sources show no link to players. `data_sources.url` can be empty, and repository addresses are kept for admins only.
14. **Reports.** "Should something else count?" on every round result and on the results page. Reports are validated, rate-limited, de-duplicated and reviewed in Admin, Reports. Feedback and Contact messages go to Admin, Feedback.
15. **Results page.** Score out of the mode's starting points, band legend, a Continents "play again", expandable round details with labelled correct, missed and incorrect countries, and the report link.
16. **Migrations.** `20261119000008_guest_modes_reports.sql` (new). Migration 7 is unchanged and is included in the hosted update because the hosted project never recorded it. The hosted update file also rebuilds the unplayed World schedule and adds the Continents pool.
17. **Security.** See [SECURITY_REVIEW.md](SECURITY_REVIEW.md): hashed single-use claim tokens, admin-only report access, new rate limits, cooldown priority, and source-link filtering.
18. **Localization.** 140 new or changed strings in all six languages, including Arabic right-to-left. A unit test checks that every language has every English key and keeps its placeholders.
19. **Performance.** See [PERFORMANCE.md](PERFORMANCE.md). Local median: first paint 136 ms, lobby buttons 591 ms, lobby map 1,187 ms. Not measured on real devices or the deployed site.
20. **Tests implemented.** New: UNIT-SCORE-10/11, UNIT-I18N-01/02, DB-RULE-01…08, DB-GUEST-01…04, DB-REP-01…03, DB-SRC-01, E2E-24…35. Rewritten for the new UI: E2E-01…23.
21. **Tests passed.** Unit 49/49 (39 engine + 10 translation), database 63/63, end-to-end 35.
22. **Tests failed.** None at the end. 5 end-to-end tests failed on the first full run and passed after fixes (details in TEST_COVERAGE.md).
23. **Tests skipped.** 1: the screenshot helper `e2e/screens.spec.ts`, which runs only with `SHOTS_DIR` set.
24. **Existing failures.** None known. The full end-to-end suite was not re-run after the last mobile layout fix; only the affected tests were.
25. **Deployment.** Not deployed. The live site still runs the previous version from `main`. The `redesign` branch is pushed.
26. **Manual configuration needed.** Turn on anonymous sign-ins; set the Site URL and redirect URLs; run `redesign-update.sql` in the SQL Editor; optionally add the Google provider. Then merge `redesign` to `main`. Steps are in [DEPLOYMENT.md](DEPLOYMENT.md).
27. **Remaining work.** See [REMAINING_WORK.md](REMAINING_WORK.md).
28. **How to test.** After the steps in item 26:
    - Open https://country-zero.pages.dev in a private window. You should land in the lobby and be able to press Play Daily Challenge without signing up.
    - Finish a game (a quick way is to lose it). Press Play again: "Save your progress" should appear. Press Later and the game starts.
    - In the final round, select so that two countries remain and press Eliminate: the Final Round dialog appears and your points do not change.
    - Lose a World game: the lobby shows a 12-hour countdown and the Daily buttons are blocked, while Play Continents still works.
    - Play Continents, pick Europe: the HUD shows 25 points.
    - Drag the lobby map east and west across the Pacific: it should be continuous, and hovering New Zealand shows its flag and name.
    - After a round, press "Should something else count?", send a report, then sign in as admin and open Admin, Reports.
    - Create an account from the guest window: your earlier games should appear in your profile.
    - Switch the language to العربية: the layout flips to right-to-left.
