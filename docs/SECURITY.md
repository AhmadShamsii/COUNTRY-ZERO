# Security

This document describes the measures in place and their known limits. It is not a claim of complete security.

## Measures

- **No secrets in the frontend.** The browser has only the Supabase URL and the anon (publishable) key. The service-role key is never used in frontend code or committed. `.env*` files are git-ignored.
- **Row level security on every table.** The public schema has all grants to `anon` and `authenticated` revoked, and only named RPCs are granted (`20261118000005_leaderboard_analytics_grants.sql`). Players can read only their own attempts and rounds.
- **Server-side scoring.** `submit_round` validates the selection (must be active countries, no duplicates, at most 200), scores it, and updates points and progression in one transaction under a row lock. Request IDs make retries idempotent. Simultaneous submissions from two tabs score once (DB-GAME-11).
- **No early reveal.** The hidden country, matching sets and future rounds never leave the server before the reveal (DB-GAME-01, DB-SEC-01, E2E-15).
- **Admin checks in SQL.** Every `admin_*` RPC calls `require_admin()`, so hiding the admin UI is not the only protection (DB-SEC-04, E2E-21).
- **Tamper-proof challenges.** `compute_challenge` recomputes every round on the server and rejects invalid payloads (DB-CHAL-02). Snapshots are immutable (DB-SEC-07).
- **Rate limits** on starting, submitting, profile updates and analytics events. The analytics allow-list and payload size are enforced (DB-SEC-06).
- **HTTP headers** (`public/_headers`): a Content Security Policy that limits connections to the same origin and Supabase, `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'` and a strict referrer policy.
- **Validated input.** Zod parses responses in the client. Display names are 2 to 32 characters with no angle brackets. Timezones are checked against Postgres.

## Supabase advisor notes

- "Security definer function executable by anon or authenticated" lists the intended API. Each function checks `auth.uid()` and, for admin functions, the admin role.
- `rate_limits` has RLS and no policies on purpose, so only definer functions can read or write it.
- Leaked password protection (HaveIBeenPwned) is off. Turn it on under Authentication if your plan supports it.

## Known limits

- The test admin account (`admin@test.com` / `admin1234`) uses a weak password at the owner's request. Change it, or remove the admin role, before sharing the site publicly.
- The client knows the full list of countries still in play each round, by design. It does not know which of them match.
- There is no CAPTCHA on sign-up. Use Supabase's bot protection if spam becomes a problem.
- There is no load testing, and no external penetration test has been done.
