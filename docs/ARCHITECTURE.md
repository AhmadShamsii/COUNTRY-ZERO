# Architecture

```
Browser (React SPA on Cloudflare Pages)
  ├─ MapLibre + PMTiles  ── /map/world.pmtiles (static, same origin)
  ├─ Zustand game store  ── optimistic selection only; never scores
  └─ supabase-js (anon key + user JWT)
        │  RPC over HTTPS
        ▼
Supabase
  ├─ Auth (email + password)
  ├─ PostgREST → security-definer RPCs (the only gameplay API)
  └─ Postgres: tables with row level security, all scoring and progression in SQL
```

## Principles

- **The server is authoritative.** The browser sends a selection; `submit_round` scores it against the stored challenge snapshot and returns the outcome. Points, wins, cooldowns and unlocks are computed only in SQL.
- **Nothing is revealed early.** `attempt_view` returns the current statement and the countries still active. Correct answers come back only after a round is submitted, and the hidden country only after a win. Players cannot read the `challenges`, `challenge_rounds`, `question_versions` or `country_facts` tables (RLS plus revoked grants).
- **Challenges are immutable snapshots.** A challenge stores each round's question version, active set and eliminated set. Editing a question creates a new version and never changes an existing challenge. Triggers forbid updating or deleting snapshots.
- **Deterministic generation.** `src/lib/engine/generator.ts` uses a seeded PRNG and bitsets. The admin generator runs it in a web worker. `compute_challenge` in SQL re-validates every rule before saving, so a tampered client payload is rejected.

## Code layout

| Path | Contents |
|---|---|
| `src/app` | App shell, routes, layout, error boundary |
| `src/features/game` | Play page, HUD, review panel, results, share card |
| `src/features/map` | `MapController` (MapLibre wrapper, feature-state styling), `WorldMap` |
| `src/features/countries` | Country registry, search, virtualised country list |
| `src/features/home`, `calendar`, `leaderboard`, `settings`, `auth`, `challenges` | Player pages |
| `src/features/admin` | Admin area (English only) and generator worker |
| `src/lib/engine` | Pure TypeScript engine: rules, validation, generator, scoring, progression |
| `src/services/api.ts` | Typed RPC client with Zod parsing |
| `src/i18n` | i18next setup and six locale files |
| `supabase/migrations` | Schema, RLS, RPCs, grants |
| `supabase/seed.sql`, `seed-challenges.sql` | Generated seed (countries, facts, questions, challenges, schedule) |
| `scripts/` | Data pipeline, tile builder, seed builders, local stack |

## Main database objects

- `countries`, `country_facts`, `fact_attributes`, `data_sources`: registry and facts.
- `questions`, `question_versions`, `question_events`, `question_categories`: question bank with history.
- `challenges`, `challenge_rounds`, `generation_runs`, `schedule_days`, `schedule_slots`: challenges and the daily schedule.
- `attempts`, `attempt_rounds`: player games. `player_state` stores the cooldown and active attempt. `profiles` stores name, language and timezone.
- `analytics_events`, `rate_limits`, `user_roles`, `game_config`.

"Today" for a player is computed on the server from the server clock and the player's stored timezone (`player_today`). Timezone changes are limited to once per 24 hours.
