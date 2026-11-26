# Country Zero

A browser geography elimination game. Each round names a group of countries to eliminate ("Eliminate every country that is landlocked"). Select every country still in play that matches, protect the hidden country, and finish the final round with exactly one country left. Every missed match and every wrong pick costs one point.

- **Play straight away.** First-time visitors play as guests (Supabase anonymous sign-in). After their first finished game, guests are reminded now and then to create an account, and signing up or signing in with email or Google keeps their games.
- **Daily Challenge (World mode):** 3 World challenges a day, 100 starting points each. Each one unlocks only when the previous one is won. A loss, or winning Challenge 3, starts a 12-hour cooldown. A 7-day archive lets players recover missed days.
- **Continents mode:** Asia, Europe, Africa or Americas & Oceania, 25 starting points each, unlimited games and no cooldown.
- A lobby with an explorable world map, a typing question with optional sound, a two-column list of remaining countries with real flags, centered round results, and expandable round-by-round results.
- "Should something else count?" reports from players, with an admin moderation queue.
- 195 playable countries (193 UN members, Holy See, State of Palestine). Other territories are on the map but disabled, with an explanation.
- Six languages (English, Spanish, French, German, Portuguese, Arabic with right-to-left layout), daily and weekly leaderboards and a share card.
- Admin area with a question editor, a deterministic challenge generator, a scheduler, reports, feedback, player stats and analytics.

The full rules are in [docs/GAME_RULES.md](docs/GAME_RULES.md).

## Stack

React 19 + TypeScript, Vite, Tailwind 4, Radix UI, Zustand, TanStack Query and Virtual, i18next, Zod. Map: MapLibre GL + PMTiles (a 1.1 MB vector tileset in `public/map`). Flags: `flag-icons` SVGs (MIT) in `public/flags`. Backend: Supabase (Postgres, Auth with anonymous and Google sign-in, PostgREST, row level security, security-definer RPCs). Tests: Vitest and Playwright. Hosting: Cloudflare Pages.

## Quick start (local)

```bash
pnpm install
pnpm local:setup     # one-time: downloads Postgres 16, Supabase Auth and PostgREST binaries, writes .env.local
pnpm local:start     # starts the local stack (Postgres :54322, gateway :54321)
pnpm local:reset     # applies supabase/migrations + seed
pnpm dev             # http://localhost:5173
```

The local setup does not need Docker. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the hosted setup.

## Commands

| Command | What it does |
|---|---|
| `pnpm build` | Type-checks and builds to `dist/` |
| `pnpm lint`, `pnpm typecheck` | ESLint, TypeScript |
| `pnpm test` | Engine and translation unit tests |
| `pnpm test:db` | Database integration and security tests (needs the local stack) |
| `pnpm exec playwright test` | End-to-end tests, desktop and mobile (needs the local stack) |
| `pnpm data:build`, `pnpm tiles:build`, `pnpm seed:sql` | Rebuild the country data, map tiles and seed SQL from `data/raw` |
| `pnpm challenges:generate` | Generate and schedule seed challenges |
| `pnpm audit` | Dependency audit |
| `pnpm tsx scripts/build-hosted-update.ts out.sql` | One SQL file that upgrades the hosted database to the redesign |

## Documentation

- [Game rules](docs/GAME_RULES.md)
- [Project status](docs/PROJECT_STATUS.md) and [remaining work](docs/REMAINING_WORK.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md), including the hosted upgrade and the Supabase auth settings
- [Data sources](docs/DATA_SOURCES.md)
- [Security review](docs/SECURITY_REVIEW.md)
- [Test coverage](docs/TEST_COVERAGE.md)
- [Performance](docs/PERFORMANCE.md)
- [Admin guide](docs/ADMIN_GUIDE.md)
- [Assumptions and decisions](docs/ASSUMPTIONS_AND_DECISIONS.md)
