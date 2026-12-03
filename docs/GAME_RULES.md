# Game rules

These are the rules as the server enforces them (`supabase/migrations/20261119000008_guest_modes_reports.sql`, with the end-of-game reveal from `20261120000009_identity_question_intel.sql`). The browser shows them but never decides them.

## A game

- Each round shows a statement, for example "Eliminate every country that is landlocked".
- Select every country still in play that matches it, on the map or in the Remaining Countries list, then press **Eliminate Selected**. **Clear Selection** empties the selection.
- Every matching country leaves the board after the round, whether or not you selected it.
- Each missed match costs 1 point. Each wrong selection costs 1 point. Correct selections cost nothing.
- Points never go below 0. Reaching 0 ends the game as a loss.
- Time is recorded and shown, but never affects the score.

## Starting points

| Mode | Starting points | Rounds |
|---|---|---|
| World (Daily Challenge) | 100 | 10 to 15 |
| Continents (Asia, Europe, Africa, Americas & Oceania) | 25 each | 5 to 7 |

The values live in `game_config` (`world_mistake_budget`, `continent_mistake_budget`). The server copies the value into each attempt when it starts, so clients cannot change it, and changing the values later never rescores games that already started (fixed values since 2026-11-25).

## The final round

- The final round must leave **exactly one** country.
- If a selection would leave zero countries or more than one, the game shows the Final Round dialog with a **Review Selection** button. Nothing is recorded and no points are deducted. The server checks the same rule (`final_must_leave_one`) in case the browser is bypassed.
- If the one remaining country is the hidden country, the game is won and the hidden country is revealed.
- If the one remaining country is not the hidden country, the game is lost, even with points left.

## End of the game

- A game ends with a WIN or LOSS screen straight after the last submission (no ordinary round dialog). It shows the result, the score, and the hidden country.
- **The hidden country is revealed once the attempt is over, whether it was won or lost.** While a game is in progress it never reaches the browser (DB-GAME-01, E2E-15). Before the identity upgrade (2026-11-19) a loss kept it secret; that changed by design in the identity upgrade.
- From the end screen the player can see the round details, go home, or start the next game: the next Daily challenge if it is unlocked, another game on the same continent, or Continents.

## World mode (Daily Challenge)

- Each day has 3 World challenges, played in order.
- Challenge 2 unlocks only after Challenge 1 is won, and Challenge 3 only after Challenge 2 is won.
- A loss locks the rest of that day's challenges and starts a 12-hour cooldown.
- Winning Challenge 3 also starts a 12-hour cooldown.
- During the cooldown no new World or archive challenge can start. An unfinished game can still be resumed.
- "Today" comes from the server clock and the player's stored timezone. A player can change their timezone at most once every 24 hours.

## Archive (Practice)

- Today and the previous 6 days are in the archive. Older days are expired and view-only.
- A missed puzzle from those days can be played as **Practice**. A finished puzzle is review-only.
- Practice games stay in the player's history (marked Practice) but never count toward leaderboards, streaks, achievements, profile statistics or the daily percentages shown to other players.

## Share links

- Only daily puzzles from the last 7 days can be shared and played from a link.
- Links to retired pre-rework puzzles, to old unlimited Continents games and to older days say "This link has expired".

## Continents

- Unlimited Continents play was removed in the 2026-12 rework (`start_continent_attempt` answers `mode_unavailable`). Finished Continents games, their stats and badges are kept; a game already in progress can be finished.
- Continents appear as scheduled daily puzzles: 5 to 7 rounds, caps 8/12/15/20, 25 points. Weekly schedule: Monday Europe, Tuesday Africa, Wednesday Asia, Thursday the Americas & Oceania, Friday and Saturday a mystery continent, Sunday World (staging; live keeps a mystery continent on Sunday until Ahmad turns World on). Puzzles of the same continent use a different final question whenever the library allows, and mostly new questions.
- Regions: Asia, Europe, Africa, Americas & Oceania. Every playable country is in exactly one region (`countries.continent`).

## Results and bands

- Score is the points left on a win, and 0 on a loss.
- The band is based on the share of starting points kept, so both modes read the same: Cartographer (95% or more), Navigator (85%), Explorer (70%), Voyager (50%), Wanderer (any win below that), Stranded (loss).
- Daily and weekly leaderboards count World games only, ranked by total score and then wins.
- The Leaderboard link is hidden until a board has 20 players. Weekly appears once 20 players have played that week, and Daily once 20 have played that day; there is no "opens once" message. "You got further than X% of players" appears only once 20 players have finished the puzzle.

## Daily reminder

- "Remind me tomorrow" (end screen, home page once today's puzzle is done, profile) turns on a reminder every day at 11 AM in the player's own time zone.
- Accounts with an email get an email; any player can also turn on browser notifications. No reminder is sent on a day the player has already started or finished the daily puzzle.
- The profile shows the reminder and turns it off (which also removes browser notifications).

## Guests

- A first-time visitor plays straight away as a guest (a Supabase anonymous account named "Guest …"). Guests follow every rule above, including the cooldown.
- After a guest's first finished game, starting the next game shows **Save your progress**: "Create an account to keep your progress and access your game history across devices." Pressing **Later** starts the game. The reminder returns after 3 more finished games.
- The reminder never interrupts a game and is never shown to signed-in players. If a cooldown is active, the cooldown message comes first.
- Creating an account or signing in (email or Google) moves the guest's games, cooldown and progress to the account.

## Countries

- 195 playable countries: 193 UN members, the Holy See and the State of Palestine.
- Territories and partially recognised states are drawn on the map but cannot be selected. Clicking one explains why.
- Israel is never the hidden country and is always eliminated by a normal question.

## Reporting a round

After a round, **Should something else count?** lets a player suggest countries and add an explanation and an optional source. Reports go to the admin moderation queue. A report never changes a published question or challenge.

## How puzzles get harder (generator tiers, since 2026-12)

- Each round gets a tier from its position: the first 40% of rounds are tier 1 (easy), the next 30% tier 2 (medium), the next 20% tier 3 (hard) and the last 10%, always including the final round, tier 4 (extra hard). For 6 rounds that is 1, 1, 2, 2, 3, 4.
- A round never uses a question harder than its tier, and at most one level easier. Tier 1 may use easy or medium questions. The final round uses hard or extra-hard questions.
- Caps by tier: Continents 8 / 12 / 15 / 20 (counted against the countries still in play), World 20 / 25 / 35 / 35 (counted on the question's complete answer set).
- Only allowed categories are used (`ALLOWED_CATEGORIES` in `src/lib/engine/config.ts`, mirrored in `game_config.allowed_categories`).
- Number questions are not used while a country still in play is within 5% of the cutoff.
- Nothing is relaxed: if no puzzle fits, the generator says which tier and pool ran out of questions.
