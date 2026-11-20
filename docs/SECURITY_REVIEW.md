# Security review

Reviewed 2026-11-19 for the gameplay, guest mode and rules redesign (branch `redesign`), and again the same day for the identity and question-intelligence upgrade (branch `identity-upgrade`). This describes the measures in place and their known limits. It is not a claim that the application is completely secure. No external penetration test has been done.

## Measures

- **No secrets in the frontend.** The browser has only the Supabase URL and the anon (publishable) key. The service-role key is never used in frontend code or committed. `.env*` files are git-ignored.
- **Row level security on every table.** All grants to `anon` and `authenticated` on the public schema are revoked, and only named RPCs are granted. Players can read only their own attempts and rounds. The new tables (`guest_claims`, `question_reports`, `feedback`) have RLS enabled and no player policies; only definer functions touch them.
- **Server-side scoring and rules.** `submit_round` validates the selection, scores it and updates points and progression in one transaction under a row lock. Starting points, the final-round rule, win-to-unlock, the cooldown and Continents limits are all decided in SQL (DB-RULE-01…08). Request IDs make retries idempotent, and simultaneous submissions or starts score or create once (DB-GAME-11, DB-RULE-07).
- **Cooldown cannot be bypassed by the client.** `slot_block_reason` checks the cooldown before slot locks, archive starts are blocked too, and a guest who signs in keeps the later of the two cooldowns (DB-GAME-05, DB-GUEST-03).
- **No early reveal.** The hidden country, matching sets and future rounds never leave the server while a game is in progress. The hidden country is revealed only once the attempt has ended (won or lost) (DB-GAME-01, DB-SEC-01, DB-RULE-03, E2E-15).
- **Admin checks in SQL.** Every `admin_*` RPC, including the new report and feedback RPCs, calls `require_admin()` (DB-SEC-04, DB-REP-02, E2E-21). Guests cannot open the admin area, and the UI guard is not the only protection.
- **Tamper-proof challenges.** `compute_challenge` recomputes every round on the server. Snapshots are immutable, and reviewing a report never edits a question or challenge (DB-SEC-07, DB-REP-02).
- **Rate limits.** Starting (20/min), submitting (30/min), guest claims (10 per 10 min), reports (5 per 10 min), feedback (5 per 10 min) and analytics events (60/min per user, 5,000/min overall).
- **HTTP headers** (`public/_headers`): a Content Security Policy that allows scripts, styles, images, flags and map tiles from the same origin only and connections to the same origin and Supabase; `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a restrictive Permissions-Policy.
- **Validated input.** Zod parses responses in the client. Report text, suggested countries and source URLs are validated in SQL (DB-REP-01, DB-REP-03). Map tooltips set names with `textContent`, never HTML.

## Changes reviewed in this redesign

| Area | What was checked | Result |
|---|---|---|
| Guest accounts (Supabase anonymous auth) | Guests get a real `auth.uid()` and follow every rule. Account-only pages and admin RPCs exclude them (`is_guest()` reads the JWT `is_anonymous` claim). | Tested: DB-GUEST-01, DB-SEC-05, E2E-28 |
| Guest-to-account hand-over | The guest creates a single-use claim token before signing in. Only its SHA-256 hash is stored, it expires after 2 hours, and claiming deletes it. A token cannot be reused or used by another user. Duplicate attempts for the same challenge are not copied. | Tested: DB-GUEST-03, DB-GUEST-04, E2E-30 |
| Claim token storage | The token is kept in `localStorage` (`cz.claim`) between the sign-in redirect and the claim. Anyone with script access to the page during that window could read it; the CSP allows same-origin scripts only. | Accepted risk, documented |
| Reports and feedback | Insert only through definer RPCs, validated and rate-limited. Players cannot read other players' reports. | Tested: DB-REP-01…03, E2E-27, E2E-34 |
| Source links | Player-facing source links go through `public_source_url`, which hides links to code repositories. `data_sources.url` may now be null; internal provenance is kept in a separate field. | Tested: DB-SRC-01 |
| Google sign-in | Uses Supabase's OAuth flow. No Google secret is in the repository or the frontend. | Not tested; the provider is not configured |
| Test hooks | `window.__czGame`, `__czMap` and `__czLobby` exist only when built with `VITE_E2E_HOOKS=1`. Production builds leave them out. | Checked by build flag |

## Changes reviewed in the identity and question-intelligence upgrade (branch `identity-upgrade`)

| Area | What was checked | Result |
|---|---|---|
| End-of-game reveal | `attempt_view` now includes the hidden country once the attempt is won **or lost**. While it is in progress the field is null, and future rounds' answer sets are never sent. | Tested: DB-GAME-01, DB-RULE-03 (updated), E2E-15, E2E-16 (updated) |
| New admin functions | Every new RPC (`admin_save_category_v2`, `admin_save_category_group`, `admin_save_topic`, `admin_add_evidence`, `admin_remove_evidence`, `admin_save_question_meta`, `admin_create_candidate`, `admin_question_library`, the replaced status and publish functions) calls `require_admin()`. Players get `forbidden`. | Tested for four of them (DB-QI-01); the rest reviewed in the migration |
| New tables | `question_topics` and `question_evidence` have RLS with admin-only read policies; players cannot read them. `question_category_groups` is public read (names only). `question_readiness` has execute revoked from players. | Tested: DB-QI-01 (tables); the revoke was reviewed, not tested |
| Manual approval | Saving never publishes; AI-discovered questions cannot be verified straight away or published before evidence verification; verification needs a note and a clear readiness list; automatic and AI statuses are system-only. | Tested: DB-QI-03, DB-QI-04, E2E-41 |
| Evidence input | URLs must be https; country ids must be canonical; removal is a soft delete with a reason and an event log. | Tested: DB-QI-05 |
| AI key | The Anthropic key exists only as an Edge Function secret. The browser calls the function with the admin's JWT; the function checks `is_admin` before calling the model. Inputs are length-limited and group ids pattern-checked. | Reviewed. Not tested against the real API (no key). CORS allows any origin, but every call still needs a valid admin JWT. |
| AI output | Stored only in `ai_payload` on an admin-only question and shown to admins as unverified. It never reaches players and is never published without manual approval. | Tested for the not-configured path: E2E-43 |
| Ranking scores | Explorer traces run in the admin's browser from the admin-only generator pool. Players never receive question rankings. | Reviewed |
| Analytics | `theme_changed` and `audio_changed` were added to the event allow-list; values are short enums. | Tested: DB-QI-08 |

## Supabase advisor notes

- "Security definer function executable by anon or authenticated" lists the intended API. Each function checks `auth.uid()` and, for admin functions, the admin role.
- `rate_limits`, `guest_claims`, `question_reports` and `feedback` have RLS and no player policies on purpose.
- Anonymous sign-ins: Supabase recommends CAPTCHA or Turnstile to limit abuse. It is not configured. Each guest is rate-limited per user, but there is no limit on creating new guests beyond Supabase's own auth limits.
- Leaked password protection (HaveIBeenPwned) is off. Turn it on under Authentication if your plan supports it.

## Known limits

- The test admin account (`admin@test.com` / `admin1234`) uses a weak password at the owner's request. Change it, or remove the admin role, before sharing the site publicly.
- Guest accounts that never sign in stay in `auth.users`. There is no clean-up job yet.
- The client knows the full list of countries still in play each round, by design. It does not know which of them match.
- No CAPTCHA on sign-up or on anonymous sign-in.
- No load test and no external penetration test.
- The `discover-questions` Edge Function has no rate limit of its own beyond admin-only access and Anthropic's limits. Admin accounts should be few and trusted.
- `pnpm audit` reported no known vulnerabilities on 2026-11-19. That covers published advisories only.
