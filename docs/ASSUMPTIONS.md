# Assumptions and decisions

| # | Topic | Decision | Why |
|---|---|---|---|
| 1 | Playable set | 193 UN members + Holy See + State of Palestine = 195 | As specified. Holy See uses the Vatican City geometry. |
| 2 | Disputed or partially recognised places | Shown on the map, disabled, with an explanation | Keeps the map complete without taking a position. |
| 3 | Continent groups | Asia & Oceania, Europe, Africa, Americas | Four groups as specified. Oceania is merged with Asia so each pool can produce 5 to 7 rounds. |
| 4 | Scoring | Score = points remaining on a win, 0 on a loss | Simple and matches the 100-point budget. Time is recorded but never affects the score. |
| 5 | Leaderboards | Daily and weekly totals of official scores, ranked by total and then wins | Recovery attempts count toward the date they belong to. |
| 6 | "Today" | Server clock + the player's stored timezone | The browser clock is never trusted. Timezone changes are limited to once per 24 hours to stop date hopping. |
| 7 | Cooldown | 12 hours after any loss, or after winning the last challenge of a date | As specified. It blocks starting new official challenges, including archive ones, but not resuming. |
| 8 | Archive | Today plus the previous 6 days are playable as recovery. Older days are view-only. | 7-day window as specified. |
| 9 | Hidden country | Never sent before a win. After a loss it stays hidden. | The spec says not to expose it before the reveal. A loss reveals only the countries already eliminated. |
| 10 | Israel | Never hidden, always eliminated in every challenge | As specified. Stored as `never_hidden` config and enforced in both the generator and SQL. |
| 11 | Unknown data | A country with missing data for a rule is "unknown", and such a question is never used while that country is in play | Avoids wrong answers from gaps in the data. |
| 12 | Question source | Published datasets and deterministic code only, no language model | As specified. |
| 13 | Admin language | English only | Saves translation effort on a staff-only area. The player UI has six languages. |
| 14 | Map | Self-hosted PMTiles (1.1 MB) from Natural Earth 1:50m | No third-party tile service or API key needed, and it works on Cloudflare Pages as a static file. |
| 15 | Seed content | 45 questions and 93 challenges scheduled from 2026-11-09 to 2026-12-09 | Enough to play and test. Admins need to add more days before 2026-12-09. |
| 16 | Test admin | admin@test.com / admin1234 | Requested by the owner for easy testing. Must be changed before public launch. |
| 17 | Hosted setup | Applied through one SQL Editor paste | The build container cannot reach supabase.co, and connector writes needed approvals that could not be shown. |
| 18 | Guest play | Not supported. Playing requires an account. | Server-side scoring and progression need a user. Guests can view the landing page, How to Play and shared challenge links. |
