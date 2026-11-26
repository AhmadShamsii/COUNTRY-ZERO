# Deployment

## Supabase (hosted)

Project: `country-zero-dev` (ref `rpfjxndnedltqajxoweu`, region ap-south-1).

A new project needs:

1. **Schema and data.** Apply `supabase/migrations/*.sql` in order, then the seed. The two options are:
   - With the Supabase CLI: `supabase db push`, then run `supabase/seed.sql` and `supabase/seed-challenges.sql`.
   - From the dashboard: run `bash scripts/build-hosted-setup.sh out.sql`. It builds one transaction with migrations 3 to 6, a compact seed and the admin role. The script assumes migrations 1 and 2 are already applied. Paste the whole file into the SQL Editor. If the editor shows a Row Level Security warning, choose "Run without RLS", because every table already enables RLS itself. `scripts/local-stack/verify-hosted-seed.sh` proves that the compact seed equals the full seed.
   - Apply later migrations (such as `20261118000007_trigger_search_path.sql`) the same way.
2. **Admin user.** Create the user under Authentication, then run:
   `insert into public.user_roles (user_id, role, granted_by) select id, 'admin', 'setup' from auth.users where email = '<email>';`
   Users created before the signup trigger existed also need rows in `profiles` and `player_state`; the setup script handles this for admin@test.com.
3. **Auth settings** (Authentication in the Supabase dashboard):
   - **URL Configuration:** set the Site URL to the deployed address (`https://country-zero.pages.dev`) and add `https://country-zero.pages.dev/**` as a redirect URL. Add `http://localhost:5173/**` too if you sign in with Google during local development against the hosted project.
   - **Sign In / Providers, then Anonymous sign-ins:** turn it on. Guest play depends on it. Without it, first-time visitors see a sign-in error instead of a game.
   - **Google** (optional): create an OAuth client in Google Cloud (APIs & Services, then Credentials, then OAuth client ID, type "Web application"). Add `https://<ref>.supabase.co/auth/v1/callback` as an authorized redirect URI. Paste the client ID and secret into Supabase under Sign In / Providers, then Google, and enable it. The secret stays in Supabase; it never goes into this repository or the frontend. Until this is done, the Google button explains that Google sign-in is not available.
   - If email confirmation is on, players must confirm their address before they can sign in.

## Upgrading the hosted database to the redesign

The hosted project had migrations 1 to 6 recorded (migration 7 was applied by hand but not recorded). One file brings it up to date:

1. Build it: `pnpm tsx scripts/build-hosted-update.ts out.sql` (a copy built on 2026-11-19 is `redesign-update.sql` in the project files).
2. Open it in a plain text editor, copy everything, paste it into Supabase, SQL Editor, and press Run. Choose "Run without RLS" if asked.
3. It runs as one transaction: migration 7 (safe to repeat), migration 8, a new World schedule for every date nobody has played yet, the Continents pool, and the migration records. If any part fails, nothing changes.
4. The query at the end should show 3 World challenges per future date, 0 continent slots, the Continents pool per continent, and `world_points` = 50.

Notes:
- Dates that already have attempts keep their old schedule and results.
- Run it once. A second run fails on the constraints it adds, and changes nothing because of the transaction.
- Merge the `redesign` branch to `main` only after this has run, because `main` deploys automatically and the new frontend needs the new database functions.

## Upgrading the hosted database to the identity and question-intelligence upgrade (migration 9)

The hosted project is at migration 8 after the redesign update. One file brings it to migration 9:

1. Build it: `pnpm tsx scripts/build-hosted-intel-update.ts out.sql` (a copy built on 2026-11-19 is `hosted-sql/question-intel-update.sql` in the project files).
2. Open it in a plain text editor, copy everything, paste it into Supabase, SQL Editor, and press Run. Choose "Run without RLS" if asked.
3. It runs as one transaction. It adds two status values, category groups (and maps the existing categories into them), new categories, topics (12 examples, no answers), evidence, new question columns and admin functions, and records the migration. Nothing is deleted and no question changes status.
4. The query at the end should show 17 groups, 0 categories without a group, 12 topics, and the same question counts by status as before.

It was tested on a local database built to the migration-8 state with the full seed: it applied in one transaction, and the full database and end-to-end suites then passed against it.

Merge `identity-upgrade` into `main` only after this has run, because `main` deploys automatically and the new frontend needs the new database functions.

## Upgrading the hosted database to the third batch (migrations 10 to 13)

1. Build it: `pnpm tsx scripts/build-seed-sql.ts --hosted out.sql` (a copy is `hosted-sql/batch3-update.sql` in the project files).
2. Paste it into Supabase, SQL Editor, and press Run. It is one transaction.
3. It adds the points system (World 50, Continents from the registry), feedback delivery tracking, freshness and stages, discovery jobs, refreshes dataset values in place (published question versions keep their own answer snapshots), and adds 164 library questions as **Ready for review**. Nothing is deleted or unpublished.
4. The query at the end shows questions by status and freshness and the starting points per continent.

It was tested on a local database at the migration-9 state with the previous seed and challenges: it applied cleanly, and running it a second time changed nothing.

Merge `batch3` into `main` only after this has run.

## Edge Functions for the third batch

Deploy with the Supabase CLI logged in (or the dashboard). Secrets go in Edge Functions, Secrets. Keys are never sent to the browser.

| Function | Purpose | Secrets |
|---|---|---|
| `send-feedback` | Delivers stored feedback to the inbox | `RESEND_API_KEY`, `FEEDBACK_RECIPIENT_EMAIL`, optional `FEEDBACK_FROM_EMAIL` and `FEEDBACK_CRON_SECRET` (for retrying stored messages on a schedule) |
| `auth-email` | Branded account emails (Send Email hook); needs a verified sending domain | `SEND_EMAIL_HOOK_SECRET`, `RESEND_API_KEY`, `AUTH_FROM_EMAIL` |
| `discovery-worker` | Add Question research and discovery jobs | `ANTHROPIC_API_KEY` (paid, billed by Anthropic), optional `DISCOVERY_CRON_SECRET` |
| `discover-questions` | The older topic suggestions on the Discovery page | `ANTHROPIC_API_KEY` |

`supabase functions deploy discovery-worker --project-ref <ref>` (and the same for the others).

**Scheduled discovery (optional).** To let queued jobs run without pressing Run now, call the worker every 10 to 15 minutes with
`POST /functions/v1/discovery-worker` and the headers `x-cron-secret: <DISCOVERY_CRON_SECRET>` and `content-type: application/json`, body `{"action":"process"}`
(for example with Supabase Cron and `pg_net`). Daily, batch and active-job limits still apply.

None of these functions has been deployed to the hosted project or called with real keys from this project yet: they need the secrets above.

## Email (account emails and feedback)

See [EMAIL.md](EMAIL.md): custom SMTP or the `auth-email` hook for account emails, and the `send-feedback` function
with its secrets for feedback delivery.

## Cloudflare Pages

1. Workers & Pages, then Create application, then Pages, then Import an existing Git repository. Pick the repository.
2. Production branch `main`. Framework preset None. Build command `pnpm build`. Output directory `dist`.
3. Environment variables (build time; no new variables were added by the redesign or the identity upgrade):
   - `VITE_SUPABASE_URL` = `https://<ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = the project's anon (publishable) key. This key is public by design. Never put the service-role key in the frontend.
4. `.node-version` pins Node 22. `public/_redirects` sends every route to `index.html`. `public/_headers` sets the CSP, `nosniff`, `frame-ancestors 'none'` and long caching for hashed assets and tiles.

Each push to `main` redeploys automatically.

Pages Functions (`functions/`, helpers in `pages-lib/`) are built by Pages automatically:
- `_middleware.ts` sends `country-zero.pages.dev` and `www.kliminate.com` to `https://kliminate.com` with a 301.
- `c/[id].ts` adds per-link Open Graph/Twitter tags to `/c/<share id>`; `og/[file].ts` draws the 1200×630 PNG card (built-in pixel font, no WASM, cached for a day).
- `public/_routes.json` keeps static files (`/assets`, `/map`, `/flags`, …) off Functions, so it runs about once per page view.
- They read `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` from the Pages environment and fall back to the public project values.
- Local check: `pnpm build && npx wrangler@3 pages dev dist`.

## Environment files

`.env.local` (git-ignored) holds the local stack keys and is written by `pnpm local:setup`. `.env.example` lists the variables. Never commit `.env` files.
