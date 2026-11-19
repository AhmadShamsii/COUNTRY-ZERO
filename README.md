# Country Zero

A browser geography elimination game. Each round shows a statement ("Eliminate every country that is landlocked"). Select every country still on the map that matches it. Each missed match and each wrong selection costs 1 point from a budget of 100. You win when only the hidden country remains, and lose at 0 points.

- 195 playable countries (193 UN members, Holy See, State of Palestine). Other territories are shown on the map but disabled, with an explanation.
- World mode (8–10 rounds) and continent mode (5–7 rounds, four continent groups).
- Three official challenges per day. Winning one unlocks the next. A 12-hour cooldown starts after a loss or after winning the last challenge of the day.
- A 7-day archive for recovering missed days, and resume for unfinished games.
- Results with a share card, daily and weekly leaderboards, and six languages (English, Spanish, French, German, Portuguese, Arabic with right-to-left layout).
- Admin area with a question editor (versions, validation, publishing), a deterministic challenge generator, a scheduler, player stats and analytics.

## Stack

React 19 + TypeScript, Vite, Tailwind 4, Radix UI, Zustand, TanStack Query and Virtual, i18next, Zod. Map: MapLibre GL + PMTiles (a 1.1 MB vector tileset in `public/map`). Backend: Supabase (Postgres, Auth, PostgREST, row level security, security-definer RPCs). Tests: Vitest and Playwright. Hosting: Cloudflare Pages.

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
| `pnpm test` | Engine unit tests |
| `pnpm test:db` | Database integration and security tests (needs the local stack) |
| `pnpm exec playwright test` | End-to-end tests, desktop and mobile (needs the local stack) |
| `pnpm data:build`, `pnpm tiles:build`, `pnpm seed:sql` | Rebuild the country data, map tiles and seed SQL from `data/raw` |
| `pnpm challenges:generate` | Generate and schedule seed challenges |
| `pnpm audit` | Dependency audit (production dependencies) |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Data sources](docs/DATA_SOURCES.md)
- [Security](docs/SECURITY.md)
- [Testing](docs/TESTING.md) and the [test inventory](docs/TEST_INVENTORY.md)
- [Admin guide](docs/ADMIN_GUIDE.md)
- [Assumptions and decisions](docs/ASSUMPTIONS.md)
