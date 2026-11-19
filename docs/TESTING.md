# Testing

| Suite | Command | Runs against | Latest result (2026-11-19) |
|---|---|---|---|
| Engine unit tests | `pnpm test` | Pure TypeScript (`src/lib/engine`) | 37/37 passed |
| Database tests | `pnpm test:db` | Local Postgres + Auth + PostgREST | 47/47 passed |
| End-to-end | `pnpm exec playwright test` | Production build (`vite preview`) + local stack, Chromium desktop and Pixel 7 | 24/24 passed |
| Lint, types, build | `pnpm lint`, `pnpm typecheck`, `pnpm build` | | clean |

Every test has an ID at the start of its title. The full list is in [TEST_INVENTORY.md](TEST_INVENTORY.md).

## Running locally

```bash
pnpm local:start && pnpm local:reset
pnpm test && pnpm test:db
pnpm exec playwright test --trace off
```

The end-to-end build sets `VITE_E2E_HOOKS=1`. This exposes `window.__czMap` (projects a country to screen coordinates for real map clicks) and `window.__czGame` (bulk selection for long games). Production builds do not include these hooks.

Tests that need the correct answers (for example "play a perfect round") read them straight from the database in the test process, never through the browser.

## Coverage

The suites cover the rules most likely to break the game: scoring, the reveal rules, progression and cooldown, the archive window, timezones, concurrency and idempotency, admin authorization, challenge validation and the question engine. No line-coverage percentage is claimed. Gaps are listed at the end of TEST_INVENTORY.md.

## Seed and setup checks

- `scripts/local-stack/verify-hosted-seed.sh` checks that the compact hosted seed produces exactly the same data as `supabase/seed.sql`, by comparing per-table fingerprints.
- The hosted setup file (`scripts/build-hosted-setup.sh`) was run on a local copy of the database before it was used on the hosted project. It produced 262 countries, 4,210 facts, 45 questions, 93 challenges and 1 admin, the same counts later seen on the hosted project.

## Performance and dependencies (2026-11-19)

- Landing page on a local production build (Chromium, no throttling): first contentful paint 228 ms, largest contentful paint 644 ms, about 0.97 MB of uncompressed resources. The map code (MapLibre, 1.05 MB) and tiles (1.1 MB) load only on the play screen.
- `pnpm audit`: no known vulnerabilities, in production or development dependencies.
- These numbers come from one local run, not from a real device or network. Run Lighthouse on the deployed site for field-like numbers.
