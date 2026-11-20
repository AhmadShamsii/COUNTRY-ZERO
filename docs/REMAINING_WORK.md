# Remaining work

As of 2026-11-19, after the identity and question-intelligence upgrade (branch `identity-upgrade`). Highest priority first. The redesign’s hosted update and merge are done.

## Needs the owner (blocked)

1. **Turn on anonymous sign-ins** in Supabase, Authentication, Sign In / Providers. Live guest play fails without it (the hosted auth log showed `anonymous_provider_disabled`).
2. **Upgrade the hosted database to migration 9.** Run `hosted-sql/question-intel-update.sql` in the Supabase SQL Editor (see [DEPLOYMENT.md](DEPLOYMENT.md)).
3. **Merge `identity-upgrade` into `main`** after step 2, which deploys the new frontend.
4. **AI discovery (optional, paid).** Deploy the `discover-questions` Edge Function and set the `ANTHROPIC_API_KEY` secret. Until then Discovery works without AI.
5. **Google sign-in (optional).** Finish the Google provider in Supabase, then test signing in with Google as a guest who has played.
6. **Change the test admin password** (`admin@test.com` / `admin1234`) before sharing the site publicly.

## Testing still to do

- Test on the deployed site after the merge: guest play, end-of-game screens, themes, sound, the admin sections.
- Call the AI function once against the real API after the key is set, and check that a suggestion arrives and becomes an "AI discovered" candidate.
- The edge function does not enable the API's server-side fallback options for refusals or overload; if the model refuses or the service is busy, the admin sees a readable error and can retry.
- Add an automated test that clicks a country on a repeated world copy (for example Kiribati east of the date line).
- Measure performance on a real phone and on the deployed site (Lighthouse), including the added fonts.

## Question content

- **Fill the library with verified explicit-list questions.** The 12 example topics are ideas only. Each needs a definition, sources, evidence for every country and a completeness check before it can be approved.
- **Sources page:** shows datasets and cited sources; editing a dataset record from the admin area is not built (datasets come from the data pipeline).

## Content

- **More Americas questions.** The new Continents pool has only 6 Americas challenges in a fresh database (21 on the hosted project after the update), so players will repeat them soon. More Americas-specific questions would let the generator build more.
- **Extend the World schedule.** The seed schedules 3 World challenges a day for 31 days. Admins need to generate and publish more days before it runs out.

## Product and operations

- **Guest clean-up.** Guest accounts that never sign in stay in Supabase Auth. Add a scheduled job to remove old, inactive guests and their games.
- **Bot protection.** Consider CAPTCHA or Cloudflare Turnstile on anonymous sign-in and sign-up.
- **Blog.** The spec's footer listed a Blog link. It was left out because there is no blog.
- **Leaked password protection** in Supabase Auth, if the plan allows it.
- **Bundle size.** MapLibre is 291 KB gzipped and now loads on the lobby. If the first visit feels slow on phones, the lobby map could load after the first interaction or show a static image first.
