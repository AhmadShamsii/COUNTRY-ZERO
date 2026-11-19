# Remaining work

As of 2026-11-19, after the gameplay, guest mode and rules redesign. Highest priority first.

## Needs the owner (blocked)

1. **Upgrade the hosted database.** Run `redesign-update.sql` in the Supabase SQL Editor (see [DEPLOYMENT.md](DEPLOYMENT.md)).
2. **Turn on anonymous sign-ins** in Supabase Authentication. Guest play does not work without it.
3. **Set the Site URL and redirect URLs** to `https://country-zero.pages.dev` and `https://country-zero.pages.dev/**`.
4. **Merge `redesign` into `main`** after steps 1 to 3, which deploys the new frontend.
5. **Google sign-in (optional).** Create a Google OAuth client and enable the Google provider in Supabase. Then test signing in with Google as a guest who has played.
6. **Change the test admin password** (`admin@test.com` / `admin1234`) before sharing the site publicly.

## Testing still to do

- Re-run the full end-to-end suite once (only the affected tests were re-run after the last mobile fix).
- Test on the deployed site after the merge: guest play, the reminder, sign-up hand-over, cooldown, Continents and reports.
- Add an automated test that clicks a country on a repeated world copy (for example Kiribati east of the date line) and checks it is selected once.
- Add an assertion that opens every round in the expandable results.
- Measure performance on a real phone and on the deployed site (Lighthouse).

## Content

- **More Americas questions.** The new Continents pool has only 6 Americas challenges in a fresh database (21 on the hosted project after the update), so players will repeat them soon. More Americas-specific questions would let the generator build more.
- **Extend the World schedule.** The seed schedules 3 World challenges a day for 31 days. Admins need to generate and publish more days before it runs out.

## Product and operations

- **Guest clean-up.** Guest accounts that never sign in stay in Supabase Auth. Add a scheduled job to remove old, inactive guests and their games.
- **Bot protection.** Consider CAPTCHA or Cloudflare Turnstile on anonymous sign-in and sign-up.
- **Blog.** The spec's footer listed a Blog link. It was left out because there is no blog.
- **Leaked password protection** in Supabase Auth, if the plan allows it.
- **Bundle size.** MapLibre is 291 KB gzipped and now loads on the lobby. If the first visit feels slow on phones, the lobby map could load after the first interaction or show a static image first.
