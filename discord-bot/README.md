# Kliminate Discord companion bot

Gives a Discord server its own Kliminate habit: a daily post with today's puzzle, a server board, and streaks.
The daily post also carries the quiz of the day (the same clue as Kliminate's Bluesky that day) and the last
finished puzzle's hidden country, both behind spoiler tags, with a link to its round-by-round answer page.
It runs as a Cloudflare Worker with a D1 database, so there is no server to keep running. It reads only public
Kliminate data (`public_today`, `get_share_public`, `public_quiz_pages`, `public_answer`) and stores only the results people post with `/kliminate score`.

| Command | Who | What it does |
| --- | --- | --- |
| `/kliminate today` | anyone | Today's puzzle number and continent, with the play link |
| `/kliminate score result:<paste>` | anyone | Paste the Share text; the bot reads the real result from its kliminate.com/c/ link and adds it to the server board |
| `/kliminate board [period:today\|week]` | anyone | Today's standings, or total points over the last 7 puzzles |
| `/kliminate setup channel:<#channel> [hour:0-23]` | Manage Server | Posts the daily puzzle in that channel at that UTC hour (default 08:00) |
| `/kliminate stop` | Manage Server | Turns the daily post off |

Rules: only finished daily puzzles count, only today's or yesterday's puzzle, one result per person per puzzle,
and a share link counts for the first person who posts it. Names show as mentions but never ping anyone.
Links carry `utm_source=discord`, so Discord shows up as its own source in the site analytics.

## Setup (about 20 minutes, once)

1. **Discord app.** At https://discord.com/developers/applications press New Application, name it Kliminate,
   upload the logo. On General Information copy the **Application ID** and **Public Key**. On Bot press
   Reset Token and copy the **token** (keep it secret; don't paste it in chats). Leave every Privileged
   Gateway Intent off: the bot doesn't read messages.
2. **Database and Worker** (from the repo root, signed in with `npx wrangler login`):
   ```sh
   cd discord-bot
   npx wrangler d1 create kliminate-discord        # paste the printed database_id into wrangler.toml
   npx wrangler d1 execute kliminate-discord --remote --file=schema.sql
   npx wrangler secret put DISCORD_PUBLIC_KEY      # the Public Key from step 1
   npx wrangler secret put DISCORD_BOT_TOKEN       # the bot token from step 1
   npx wrangler deploy                             # prints https://kliminate-discord.<you>.workers.dev
   ```
3. **Connect Discord to the Worker.** In the Discord app's General Information, set Interactions Endpoint URL
   to the workers.dev URL from step 2 and save (Discord sends a signed test; saving fails if the key is wrong).
4. **Register the command** (from the repo root):
   ```sh
   DISCORD_APP_ID=<application id> DISCORD_BOT_TOKEN=<token> node discord-bot/scripts/register-commands.mjs
   ```
5. **Invite link** to share with server owners (View Channel, Send Messages, Embed Links):
   `https://discord.com/oauth2/authorize?client_id=<application id>&scope=bot+applications.commands&permissions=19456`
6. In your own server run `/kliminate setup channel:#daily-kliminate hour:8`, play, and try `/kliminate score`.

Tests: `pnpm vitest run --project unit tests/unit/discordBot.test.ts` (the database tests use Node's built-in SQLite and skip on older Node).
