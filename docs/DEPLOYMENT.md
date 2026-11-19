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
3. **Auth settings.** Under Authentication, then URL Configuration, set the Site URL to the deployed address and add `https://<address>/**` as a redirect URL. If email confirmation is on, players must confirm their address before they can sign in.

## Cloudflare Pages

1. Workers & Pages, then Create application, then Pages, then Import an existing Git repository. Pick the repository.
2. Production branch `main`. Framework preset None. Build command `pnpm build`. Output directory `dist`.
3. Environment variables (build time):
   - `VITE_SUPABASE_URL` = `https://<ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = the project's anon (publishable) key. This key is public by design. Never put the service-role key in the frontend.
4. `.node-version` pins Node 22. `public/_redirects` sends every route to `index.html`. `public/_headers` sets the CSP, `nosniff`, `frame-ancestors 'none'` and long caching for hashed assets and tiles.

Each push to `main` redeploys automatically.

## Environment files

`.env.local` (git-ignored) holds the local stack keys and is written by `pnpm local:setup`. `.env.example` lists the variables. Never commit `.env` files.
