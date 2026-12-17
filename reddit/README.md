# Kliminate for Reddit

Kliminate is a daily geography puzzle. Every day the app posts a new puzzle in its subreddit. Each puzzle hides one
country. Every round gives a clue, such as "Eliminate all 9 countries with a coastline on the Baltic Sea", and the player
taps those countries on a world map (or picks them from a list) and eliminates them. Every country that matches the
clue leaves the board, even the ones the player missed. In the final round the player must leave exactly one country
standing: if it is the hidden country, they win.

**Who it is for:** anyone on Reddit who likes geography, maps, trivia or daily puzzles. It takes 2 to 5 minutes.

**How scoring works:** continent puzzles start with 20 points and the Sunday World puzzle with 80. Each missed country
and each wrong pick costs 1 point. Reaching 0 points ends the game as a loss. The score is the points left on a win.

**Weekly schedule:** Monday Europe, Tuesday Africa, Wednesday Asia, Thursday the Americas & Oceania, Friday and Saturday
a mystery continent, Sunday the whole World. Everyone plays the same puzzle that day.

## What players see

- **In the feed:** a small card with the puzzle number and region, and a Play button (no scrolling inside the post).
- **After tapping Play:** a short how-to-play, then the game with the map, the clue, the list of remaining countries,
  and a review after each round that shows what was correct, missed or wrong, with a short explanation and its source.
- **At the end:** the result, the hidden country, an emoji strip of the rounds, the daily streak, today's leaderboard
  and the answers to every round.
- **Comment my score:** a separate button. Nothing is ever posted automatically. A score with no message is posted as a
  reply to the app's pinned comment; a score with the player's own message is posted as a top-level comment. Both are
  posted as the player (Reddit's game score guidance).
- **Logged-out visitors** can play the whole puzzle. Logging in adds the streak, the leaderboard and commenting.

## For moderators

- Installing the app posts today's puzzle straight away. After that a new puzzle is posted every day at 13:00 UTC.
- At 18:00 UTC the app also posts a **quiz of the day**: one clue as a text post, with the answer behind a >!spoiler!< tag and a link to that day's puzzle post. It skips clues from the sub's last 14 days of puzzles. Upgrading an install (`npm run deploy`) adds the new schedule.
- The subreddit menu has **Kliminate: post today's puzzle**, which posts today's puzzle if it is not up yet.
- The app pins one comment on each puzzle post asking players to share results without spoiling the hidden country.
- Older puzzle posts stay playable; only the newest puzzle extends a player's streak.

## Data and privacy

- The app stores, per puzzle, each player's game (their selections and score), keyed by Reddit user id, plus a
  per-player total of games played, won and the current streak, and the Reddit username for the leaderboard.
- Logged-out players' games are stored under a random id kept in their browser.
- If a player uses "Should something else count?" after a round, the suggested countries and their note are stored
  for the developer to review. They are never shown to other players.
- The app makes no requests outside Reddit (no HTTP fetch domains) and links to no outside site.

## How it is built (for developers)

- A Devvit Web app: `src/client` (the post's web view), `src/server` (a Hono server with Redis and the Reddit API),
  `src/shared` (the game rules, used by the server and the tests).
- It reuses the Kliminate website's game code from `../src` (map, question panel, country list, round review, the
  puzzle generator and scoring), listed in `additionalSourceRoots`. The website's Supabase client is swapped for calls
  to this app's own `/api/rpc` routes at build time (`vite.config.ts`).
- Puzzles are generated on the server with the website's engine from `src/server/data/pool.json`, a snapshot of the
  published question library. Refresh it with GitHub Actions > **Reddit pool export** (it commits the new pool to the
  branch it runs on), then upload a new version.

### Commands (Node 24+, run in this folder)

```sh
npm install
npm run login        # once: signs the Devvit CLI in to Reddit (opens the browser)
npm run dev          # playtest in a private test subreddit
npm run deploy       # type-check, upload a new version and upgrade r/playkliminate to it
                     # (devvit upload alone leaves installed subreddits on their old version)
npm run launch       # upload and submit for Reddit's review (needed once the subreddit has 200+ members);
                     # after approval, run `npx devvit install r/playkliminate` to switch the subreddit to it
npm test             # plays generated puzzles for every weekday through the rules
```

`npx tsx tests/local-server.ts` serves the built app at http://127.0.0.1:5199/game.html with an in-memory server, for a
quick look without Reddit.

## Fetch Domains

None. The app only uses Reddit's own services (Redis, scheduler and the Reddit API).
