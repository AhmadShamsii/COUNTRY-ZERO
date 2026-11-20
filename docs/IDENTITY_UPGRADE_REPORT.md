# Identity, audio and question-intelligence upgrade: final report

Branch `identity-upgrade`, 2026-11-19. Built as an enhancement of the existing game, not a rebuild. **Not merged and not deployed yet**: the hosted database must be upgraded to migration 9 first (see item 12).

## 1. What was changed

- **Game end:** the last submission goes straight to a dedicated WIN or LOSS screen with the score, the hidden country, round details and a "play next" button (next Daily challenge, same continent, or Continents). The hidden country is now revealed after a loss as well as a win (it is still never sent while a game is running).
- **Identity:** light and dark themes for the whole app including the map, new fonts (Bungee, Nunito, DM Sans, self-hosted), redesigned buttons, a map-first lobby with a new headline, a five-step How to Play, a results page with a clearer hierarchy, and map tooltips that show the name first with the flag from a preloaded sprite.
- **Audio:** a central audio manager with lobby, game and results music, sound effects for selections, submissions, results and dialogs, a global mute and separate music/effects settings.
- **Admin:** reorganised into ten sections, each explaining what it is, how it works and what you can do, with honest status tags. New Question Library, evidence and completeness tracking, Question Discovery, the Algorithm explorer, category groups and Settings.
- **Questions:** a 17-group taxonomy, a stricter lifecycle with mandatory manual approval, provenance (origin, topic, AI payload, approver), and readiness checks enforced on the server.
- **Generator:** optional preferences and group-aware variety, plus a trace that explains every choice. Hard rules are unchanged.

## 2. Components and services modified

- Game: `PlayPage`, `ResultsPage`, `ReviewPanel`, `QuestionPanel`, `Hud`, `RemainingList`, `ReportDialog`.
- Home and shell: `HomePage`, `LobbyMap`, `LobbyDialogs`, `Layout`, `HowToPlay`, `Flag`, `LanguageSwitcher`, `ui.tsx`, auth, archive, leaderboard and profile pages (theme pass).
- Map: `MapController` (two palettes, switches in place), `WorldMap`, `tooltip.ts`.
- Engine: `src/lib/engine/generator.ts` and `types.ts` (preferences, trace, reject reasons, group variety, interest and report signals).
- Admin: `AdminApp`, `QuestionsPage` (rewritten), `QuestionEditor`, `GeneratorPage`, `ReportsPage`, `common.tsx`, `adminApi.ts`.
- Database: `attempt_view` (reveal after loss), `admin_set_question_status`, `admin_publish_question`, `admin_validate_question`, `admin_generator_pool`, `track_event` (replaced, backward-compatible signatures).
- Translations: all new player strings in English, Spanish, French, German, Portuguese and Arabic.

## 3. New components and services

- `src/lib/audio.ts`, `src/components/AudioControls.tsx`, `src/lib/theme.ts`, `public/theme-init.js`, `src/features/game/outcome.tsx` (WIN/LOSS screen), flag sprite (`public/flags/sprite.webp`, `scripts/build-flag-sprite.mjs`).
- Admin: `QuestionDetails.tsx` (details drawer, readiness, evidence panel, impact table), `CountrySelector.tsx`, `DiscoveryPage.tsx`, `AlgorithmPage.tsx`, `SettingsPage.tsx`, `SourcesPage.tsx`, `engineClient.ts`.
- Edge Function `supabase/functions/discover-questions` (optional AI research).
- `scripts/build-hosted-intel-update.ts` (hosted SQL builder).

## 4. Database migrations

One migration: `supabase/migrations/20261120000009_identity_question_intel.sql`. It is additive and backward compatible: two new status values, three new tables (`question_category_groups`, `question_topics`, `question_evidence`), new nullable or defaulted columns on `questions` and `question_categories`, new admin functions, and replaced functions with the same signatures. Existing categories keep their ids and are mapped into groups; existing questions are backfilled (origin, completeness, time scope) without changing their status. Nothing is deleted. Hosted file: `hosted-sql/question-intel-update.sql`.

## 5. New question categories and workflow capabilities

- **17 groups:** the spec's 15 plus People and Society and Other. Seven new categories: Sports, Entertainment and Music, Space, Nature and Wildlife, Travel and Tourism, Education and Research, Energy. Groups and categories can be added, edited, enabled and disabled in Settings; disabled ones leave the generator pool.
- **New fields:** inclusion and exclusion criteria, time scope and reference period, interest, completeness status, uncertain countries, verification method, evidence items.
- **Library:** search by statement or by country, filters in the address bar, status counts, details drawer with history.
- **Discovery:** topics (12 examples seeded as ideas with no answers), optional AI suggestions, candidates created as Draft or AI discovered.

## 6. How manual question approval works

Saving never publishes. A question moves Draft (or AI discovered) → Needs verification → Evidence verified → Published. Moving to Evidence verified requires a note and an empty readiness list; for an explicit country list that means completeness confirmed, no uncertain countries, at least one evidence item and a verification method. **Approve and publish** is a separate admin action that records `approved_by` and `approved_at` and creates a new version. AI-discovered questions cannot skip verification. All of this is enforced in SQL, not just in the UI (DB-QI-03, DB-QI-04, E2E-41).

## 7. How the algorithm explorer works

It runs the real generator (the same TypeScript engine the Challenge Preview uses) in a web worker on the live admin pool, with optional preferences: mode, continent, hidden country, rounds, difficulty range, min/max % removed per round, variety, novelty, seed and per-group weights. With `trace: true` the engine replays the chosen sequence and returns, for every round, the chosen question and why, the eligible alternatives with their ranking, and the rejected questions grouped by reason. Preferences narrow the search but never relax a hard rule (ENG-PREF-01/02). It saves nothing (E2E-44).

## 8. How audio preferences and playback work

All sound is synthesised in the browser with the Web Audio API, so there are no audio files and nothing to license. Each route picks a scene (lobby, game, results; none in admin). Changing scene crossfades; staying in the same scene never restarts the music. Effects play for select, deselect, submit, correct, incorrect, reveal, dialogs, win and lose. New players start with sound on; a global mute and separate music/effects switches and volumes are saved in this browser (`cz.audio`). Browsers block audio until the first click or key press, so audio starts then; if the browser still refuses, the game stays silent and retries only on the next interaction. Players who had turned the old sound switch off stay muted.

## 9. How light and dark map themes work

The theme is saved in this browser and applied before the first paint (`theme-init.js`), so there is no flash. The map has two full palettes (ocean, four land tones, borders, selection, eliminated, territories, disputed areas, correct/missed/incorrect and the winner). Switching the theme updates the map's paint properties and patterns in place, without reloading tiles or losing the game state.

## 10. Tests executed and results

| Suite | Result |
|---|---|
| Unit (engine + translations) | 54/54 passed |
| Database (local Postgres + Auth + PostgREST) | 71/71 passed, also after applying the hosted migration-9 file to a migration-8 database |
| End-to-end, desktop (fresh database) | 39 passed, 0 failed, 4 skipped (screenshot helpers only) |
| End-to-end, mobile (Pixel 7) | 2/2 passed |
| Type check, lint, production build | clean; production build contains no test hooks |

New tests: ENG-TRACE-01/02, ENG-PREF-01/02, ENG-VAR-01, DB-QI-01…08, E2E-40…45. Existing tests were updated where the design changed on purpose (lobby text, tooltips, WIN/LOSS screen, default sound, reveal after loss). Details and the exact history of failures are in [TEST_COVERAGE.md](TEST_COVERAGE.md).

## 11. Incomplete functionality

- **AI discovery is not live.** The Edge Function is written but not deployed, and it has never been called against the real API, because no key is configured. The page shows "Not configured", and the rest of Discovery works without it.
- **The AI function does not use the API's server-side fallback options** for refusals or overload; failures show a readable error and the admin retries.
- **No verified explicit-list questions were added.** The 12 example topics are ideas without answers, as the spec requires; turning them into live questions needs real research and evidence.
- **Audio** is checked by tests only for the mute setting, not for what it sounds like; nobody has listened to it in this environment.
- **Datasets** cannot be edited from Source Management (they come from the data pipeline).
- **Hosted:** migration 9 is not applied and the branch is not merged, so none of this is live.

## 12. External keys, services and configuration required

- **Run** `hosted-sql/question-intel-update.sql` in the Supabase SQL Editor, then merge `identity-upgrade` into `main`.
- **Anonymous sign-ins** must be on in Supabase Authentication (separate from this upgrade; live guest play currently fails without it).
- **Optional:** an Anthropic API key (paid) set as the `ANTHROPIC_API_KEY` secret, and `supabase functions deploy discover-questions`.
- No new frontend environment variables.

## 13. Architectural decisions and limitations

- One engine, no parallel engine: the explorer and Challenge Preview use `src/lib/engine`; the server still re-validates saved challenges with `compute_challenge`.
- Existing status values and category ids are kept and relabelled or mapped, so published versions and challenges are untouched.
- Group-aware variety applies only when questions carry a group, so older challenges and tests behave exactly as before.
- AI output is stored as unverified on an admin-only question, never shown to players, and never published without manual approval. An LLM is never the source of truth for answers.
- Category groups map automatically through a trigger, so a freshly seeded database and the hosted database end up the same.
- Limits: the AI function has no rate limit of its own beyond admin-only access; the hidden country is revealed after a loss by design; no load or penetration test; this is not a claim that the application is completely secure.
