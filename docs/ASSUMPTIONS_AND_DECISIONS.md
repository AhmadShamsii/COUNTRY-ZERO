# Assumptions and decisions

Rows 19 onward were added for the 2026-11-19 redesign. Earlier rows were updated where the redesign changed them.

| # | Topic | Decision | Why |
|---|---|---|---|
| 1 | Playable set | 193 UN members + Holy See + State of Palestine = 195 | As specified. Holy See uses the Vatican City geometry. |
| 2 | Disputed or partially recognised places | Shown on the map, disabled, with an explanation | Keeps the map complete without taking a position. |
| 3 | Continent groups | Asia & Oceania, Europe, Africa, Americas | Four groups as specified. Oceania is merged with Asia so each pool can produce 5 to 7 rounds. |
| 4 | Scoring | World starts at 50 points, Continents at 25. Score = points remaining on a win, 0 on a loss. Bands use the share of starting points kept. | As specified in the redesign. Ratio bands make both modes read the same. Time is recorded but never affects the score. Games played before the redesign keep their 100-point start. |
| 5 | Leaderboards | Daily and weekly totals of official scores, ranked by total and then wins | Recovery attempts count toward the date they belong to. |
| 6 | "Today" | Server clock + the player's stored timezone | The browser clock is never trusted. Timezone changes are limited to once per 24 hours to stop date hopping. |
| 7 | Cooldown | 12 hours after any World loss, or after winning Challenge 3 of a date. Continents has no cooldown. | As specified. It blocks starting new World and archive challenges, but not resuming. When the cooldown and a locked slot both apply, the cooldown message is shown first. |
| 8 | Archive | Today plus the previous 6 days are playable as recovery. Older days are view-only. | 7-day window as specified. |
| 9 | Hidden country | Never sent before a win. After a loss it stays hidden. | The spec says not to expose it before the reveal. A loss reveals only the countries already eliminated. |
| 10 | Israel | Never hidden, always eliminated in every challenge | As specified. Stored as `never_hidden` config and enforced in both the generator and SQL. |
| 11 | Unknown data | A country with missing data for a rule is "unknown", and such a question is never used while that country is in play | Avoids wrong answers from gaps in the data. |
| 12 | Question source | Published datasets and deterministic code only, no language model | As specified. |
| 13 | Admin language | English only | Saves translation effort on a staff-only area. The player UI has six languages. |
| 14 | Map | Self-hosted PMTiles (1.1 MB) from Natural Earth 1:50m | No third-party tile service or API key needed, and it works on Cloudflare Pages as a static file. |
| 15 | Seed content | 45 questions. 3 World challenges per day for 31 days, from 10 days before to 20 days after the date the seed runs, plus a Continents pool of 76 published challenges (Africa 24, Asia & Oceania 24, Europe 22, Americas 6). On the hosted project the continent challenges from the old schedule stay published and join the pool, giving 138 (Africa 40, Asia & Oceania 40, Europe 37, Americas 21) in a local trial of the update. | Enough to play and test. The Americas pool is small because the generator finds few valid question sequences for it with the current 45 questions; more Americas questions would fix that. Admins need to add more World days before the schedule runs out. |
| 16 | Test admin | admin@test.com / admin1234 | Requested by the owner for easy testing. Must be changed before public launch. |
| 17 | Hosted setup | Applied through one SQL Editor paste | The build container cannot reach supabase.co, and connector writes needed approvals that could not be shown. |
| 18 | Guest play | Supported through Supabase anonymous sign-in. A guest is a real (anonymous) user, so every server rule applies unchanged. | Replaces the earlier "account required" decision, as the redesign asks. No separate guest tables or browser-side scoring were needed. |
| 19 | Daily schedule | Each day holds 3 World challenges. Continent challenges are no longer scheduled; they form the Continents pool. | The redesign makes the Daily Challenge World-only and Continents unlimited. |
| 20 | Unlocking | The next World challenge unlocks only after a win. A loss locks the rest of the day. | As specified. Before the redesign, finishing (win or loss) unlocked the next one. |
| 21 | Final round | Must leave exactly one country. An invalid selection is refused by the server without recording or deducting anything. Leaving the wrong country is a loss. | As specified. Refusing (rather than penalising) means a slip costs nothing. |
| 22 | Continents pool | The server picks the challenge the player has played least, then the one played longest ago, then at random. One Continents game can be in progress at a time. | Unlimited play without repeating content sooner than needed. |
| 23 | Sign-in reminder | Shown before starting a game when a guest has finished at least 1 game and at least 3 more since the last "Later" (`signin_prompt_interval`). Never mid-game, never for accounts, and never ahead of a cooldown message. | As specified. Checked on the server (`signin_prompt_due`) so it survives reloads and devices. |
| 24 | Guest to account | A single-use claim token (hashed, 2-hour expiry) created before sign-in links the guest to the account. Games move without duplicates; the later of the two cooldowns is kept. | Works for both email and Google sign-in, including the OAuth redirect. Supabase's own identity linking was not used because it needs manual linking enabled and does not cover signing in to an existing account. |
| 25 | Flags | Real SVG flags from the `flag-icons` package (MIT), copied to `public/flags`. | Emoji flags do not render on Windows. |
| 26 | Source links | Player-facing links point at the publishing organisation's pages (for example Our World in Data topic pages). Links to code repositories are hidden from players and kept as internal provenance. | As specified: no GitHub links for players and no made-up URLs. Sources with no suitable public page show the name and period without a link. |
| 27 | Footer | About, Rules, Scoring, Leaderboard, Feedback and Contact. No Blog link. | There is no blog. A link to nothing was left out rather than invented. |
| 28 | Map wrapping | MapLibre draws repeated world copies, so the Pacific is continuous. Framing a group that crosses the date line uses the tighter wrapped bounds. | As specified. One feature state per country is drawn on every copy, so selection stays in sync. |
| 29 | Sound | Off by default, saved per browser. The typing sound and animation stop for players who prefer reduced motion. | Avoids surprising players with audio. |
| 30 | Hosted update | One SQL file upgrades the hosted database in a single transaction. Dates that already have attempts keep their old schedule; other dates get the new World schedule. | Keeps every existing result, as the redesign requires. |
