# Portal build (CrazyGames, itch.io, Playgama)

Web-game portals have millions of daily players who browse for something new. A portal build puts Kliminate in
front of them without anyone having to find kliminate.com first.

## What the portal build changes

`VITE_PORTAL=crazygames` (via `pnpm build:portal`) builds the same game with:

- relative paths and hash routing, so it runs from the portal's sub-folder inside an iframe;
- a guest session only: no Log in / Register, no "save your progress" prompt (portals forbid external logins);
- no Share button, challenge links, friend compare, Add to Discord, install or reminder buttons
  (CrazyGames forbids links that lead to a playable web version);
- no canonical, Open Graph or JSON-LD links to kliminate.com in index.html;
- every visitor tagged `src=crazygames`, `utm_medium=portal`, so the admin stats show what the portal brings;
- the CrazyGames SDK v3 loaded, with `gameplayStart` / `gameplayStop` sent while a round is being played.

kliminate.com itself is unchanged: `pnpm build` gives exactly the same site as before.

## Build the zip

Either run **Actions > Portal build > Run workflow** on GitHub and download the `kliminate-crazygames` artifact,
or locally: `pnpm build:portal` (writes `kliminate-crazygames.zip`, about 3 MB, ~290 files).

## Submit to CrazyGames (about 20 minutes)

1. Sign up at developer.crazygames.com and choose **Submit game** > HTML5.
2. Upload the zip. Orientation: landscape and portrait both work. Mobile: yes.
3. Title "Kliminate", category Puzzle (tags: geography, quiz, map, daily, educational).
4. Description, first line: "Eliminate countries round by round and find the last country standing."
   Do not mention kliminate.com or any link.
5. Thumbnails: 1920x1080, 800x450 and 800x1200 cover images (made from the lobby screenshot).
6. Submit for **Basic launch** (no ads). CrazyGames runs a test for 7 to 21 days, until the game has
   500+ plays. The numbers they look at: average playtime, day-1 retention, conversion and click-through.

## Also upload to itch.io (5 minutes)

Same zip: New project > Kind of project: HTML > upload > "This file will be played in the browser", viewport
1280x720, mobile friendly on. itch.io allows links, so put kliminate.com in the page description.
Tag: geography, puzzle, educational, daily.

## Playgama (developer.playgama.com)

Playgama checks that the archive starts **Playgama Bridge**, so it needs its own build:
`pnpm build:portal -- playgama` (or Actions > Portal build with portal `playgama`) gives `kliminate-playgama.zip`.

That build adds, on top of the portal changes above:

- `playgama-bridge.js` (from the `@playgama/bridge` package, loaded first in index.html) and
  `playgama-bridge-config.json` next to index.html;
- `bridge.initialize()` at start, `game_ready` after the first frame, and `gameplay_started` / `gameplay_stopped`
  around each round (src/lib/portal.ts);
- sound muted while Playgama turns audio off or pauses the game (for an ad or a hidden tab).

Upload the zip in the Playgama developer console. Do not reuse the CrazyGames or itch zip there: it has no Bridge.
