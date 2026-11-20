# Architecture

```
Browser (React SPA on Cloudflare Pages)
  ├─ MapLibre + PMTiles  ── /map/world.pmtiles (static, same origin)
  ├─ Zustand game store  ── optimistic selection only; never scores
  └─ supabase-js (anon key + user JWT)
        │  RPC over HTTPS
        ▼
Supabase
  ├─ Auth (email + password, Google, anonymous guests)
  ├─ PostgREST → security-definer RPCs (the only gameplay API)
  └─ Postgres: tables with row level security, all scoring and progression in SQL
```

## Principles

- **The server is authoritative.** The browser sends a selection; `submit_round` scores it against the stored challenge snapshot and returns the outcome. Points, wins, cooldowns and unlocks are computed only in SQL.
- **Nothing is revealed early.** `attempt_view` returns the current statement and the countries still active. Correct answers come back only after a round is submitted, and the hidden country only once the attempt has ended (won or lost). Players cannot read the `challenges`, `challenge_rounds`, `question_versions` or `country_facts` tables (RLS plus revoked grants).
- **Challenges are immutable snapshots.** A challenge stores each round's question version, active set and eliminated set. Editing a question creates a new version and never changes an existing challenge. Triggers forbid updating or deleting snapshots.
- **Guests are real users.** A first visit calls `signInAnonymously`, so a guest has an `auth.uid()` and every rule in SQL applies unchanged. `is_guest()` reads the JWT `is_anonymous` claim. Before a guest signs in, `create_guest_claim` returns a single-use token (stored hashed). After sign-in, `claim_guest_progress` moves the guest's games and keeps the later cooldown.
- **One gate for starting games.** `PlayGateProvider` (`src/features/challenges/shared.tsx`) routes every new game through the same checks: cooldown first, then the guest reminder (`signin_prompt_due`), then the start RPC.
- **Deterministic generation.** `src/lib/engine/generator.ts` uses a seeded PRNG and bitsets. The admin generator runs it in a web worker. `compute_challenge` in SQL re-validates every rule before saving, so a tampered client payload is rejected.

## Code layout

| Path | Contents |
|---|---|
| `src/app` | App shell, routes, layout, error boundary |
| `src/features/game` | Play page, HUD with timer, typing question, remaining-countries list, round result dialog, report dialog, results, share card |
| `src/features/map` | `MapController` (MapLibre wrapper, feature-state styling, world copies, date-line-aware framing), `WorldMap`, hover tooltip |
| `src/features/countries` | Country registry and search |
| `src/features/home` | Lobby, lobby map, archive / continents / about / feedback dialogs |
| `src/features/calendar`, `leaderboard`, `settings`, `auth`, `challenges` | Archive calendar and day detail, leaderboards, profile, sign-in (email, Google, guest hand-over) and the save-progress reminder, start gate |
| `src/components` | Shared UI (dialogs, buttons), `Flag`, How to Play |
| `src/lib/audio.ts` | Central audio manager: synthesised music per scene (lobby, game, results) and effects, global mute, music/effects volumes, saved per browser; starts only after the first interaction |
| `src/lib/theme.ts`, `public/theme-init.js` | Light/dark theme, saved per browser and applied before first paint; the map switches palettes in place (`MapController.setTheme`) |
| `src/features/admin` | Admin area (English only): ten sections (`AdminApp.tsx`), Question Library and details drawer, editor with evidence and completeness, Discovery, Algorithm explorer, Settings, Sources; `engineClient.ts` runs the engine in a web worker |
| `supabase/functions/discover-questions` | Optional Edge Function (Deno): admin-only AI topic research through the Anthropic API, key held as a server secret |
| `src/lib/engine` | Pure TypeScript engine: rules, validation, generator, scoring, progression |
| `src/services/api.ts` | Typed RPC client with Zod parsing |
| `src/i18n` | i18next setup and six locale files (new strings are added through `scripts/i18n-patches` and `scripts/apply-i18n-patches.mjs`) |
| `supabase/migrations` | Schema, RLS, RPCs, grants |
| `supabase/seed.sql`, `seed-challenges.sql` | Generated seed (countries, facts, questions, challenges, schedule) |
| `scripts/` | Data pipeline, tile builder, seed builders, hosted SQL builders, flag copy, local stack, dev measurement scripts |

## Main database objects

- `countries`, `country_facts`, `fact_attributes`, `data_sources`: registry and facts.
- `questions`, `question_versions`, `question_events`, `question_categories`: question bank with history. Since migration 9: `question_category_groups` (17 groups), `question_topics` (Discovery ideas, no answers), `question_evidence` (sources per question, soft-deleted), and question columns for completeness, uncertain countries, inclusion/exclusion criteria, time scope, interest, origin and approval.
- `challenges`, `challenge_rounds`, `generation_runs`, `schedule_days`, `schedule_slots`: challenges and the daily schedule.
- `attempts`, `attempt_rounds`: player games. Each attempt has a `kind` (`daily` or `continent`) and its own `starting_points`. `player_state` stores the cooldown and active attempt. `profiles` stores name, language and timezone.
- `guest_claims`: hashed single-use tokens for the guest-to-account hand-over.
- `question_reports`, `feedback`: player reports and feedback, readable only by admins.
- `analytics_events`, `rate_limits`, `user_roles`, `game_config` (starting points, reminder interval).

"Today" for a player is computed on the server from the server clock and the player's stored timezone (`player_today`). Timezone changes are limited to once per 24 hours.

## Question intelligence (migration 9)

```
Topic (idea, no answers) ──► optional AI research (Edge Function, admin JWT, server key)
        │                                  │ unverified suggestions
        ▼                                  ▼
admin_create_candidate ──► Draft / AI discovered ──► Needs verification ──► Evidence verified ──► Approve and publish
                                                     (evidence, completeness,  (note + readiness)     (approved_by/at,
                                                      uncertain countries)                            new version)
```

- **One engine.** The Challenge Preview generator and the algorithm explorer use the same TypeScript engine (`src/lib/engine`); no parallel engine was added. Saving a challenge is still re-validated on the server by `compute_challenge`. The explorer runs `generateChallenge` with `trace: true` and optional preferences (difficulty range, rounds, % bounds, group weights, variety, novelty); the trace replays the chosen sequence and lists eligible and rejected questions with a reason code. Preferences narrow the search but never relax a hard rule.
- **Pool.** `admin_generator_pool` returns published versions with group, interest and open-report counts, and leaves out disabled categories and groups.
- **Readiness.** `question_readiness` extends `validate_question` with completeness, uncertain countries, evidence and verification method for explicit lists. Status changes and publishing call it on the server.
