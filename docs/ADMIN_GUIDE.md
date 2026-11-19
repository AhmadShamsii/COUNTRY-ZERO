# Admin guide

Sign in with an admin account and open **Admin** from the account menu (top right), or go to `/admin`. The admin area is in English only.

To grant the admin role to another user, run `insert into public.user_roles (user_id, role, granted_by) select id, 'admin', '<your name>' from auth.users where email = '<their email>';` in the SQL Editor.

## Dashboard
Shows player and attempt counts, question counts by status, and the upcoming schedule with each day's status and how many of its 3 slots are filled.

## Questions
- Filter by status, category, difficulty or text. Manage categories (names in six languages) from the same page.
- **Editor:** write the statement (with optional translations), pick the category, difficulty 1 to 5, family, leakage risk, source, reference period and explanation. Choose either an explicit country list (country picker) or a rule over a fact attribute (for example `population > 100000000`).
- **Preview** shows the resulting answer set, the countries with unknown data, and every validation issue.
- **Workflow:** draft, then pending review, then automatically or manually verified, then published. Rejected and archived are end states. Every save of a published question creates a new version. Existing challenges keep the version they were built with.
- **History** lists every version and event.

## Generator
Pick World or a continent, a seed and the options, then run it. The generator is deterministic: the same seed and question bank give the same challenge. It shows each round's statement, how many countries it removes, the difficulty curve and the final pool, or the reasons it failed. **Save** sends only the question version IDs and the hidden country. The server recomputes and re-validates everything before storing it.

Rules the generator and the server enforce:
- World: 8 to 10 rounds. Continent: 5 to 7 rounds.
- The final round starts with 5 to 8 countries and has difficulty 4 or 5. The first round has difficulty 3 or less, and difficulty never drops by more than 1 between rounds.
- No round removes zero countries or the hidden country. Each question family is used once.
- Israel is never the hidden country and is always eliminated. This setting is `never_hidden` in `game_config`.
- No question that has unknown data for countries still in play.

## Challenges
Lists saved challenges with their status (validated, published, unpublished, archived). A challenge that belongs to a published day cannot be unpublished or archived.

## Schedule
Each day holds up to three **World** challenges, in slot order (the Daily Challenge is World-only). Pick challenges for a date, save the draft, then publish it. A published day cannot be edited. It can be unpublished only while nobody has attempted it. The seed schedule covers 2026-11-09 to 2026-12-09. Add new days before 2026-12-09, or players will have nothing to play after that date.

## Continents pool
Continents mode draws from every published continent challenge that is not on a schedule. To add one, generate a continent challenge, save it, then set its status to **published** on the Challenges page. Keep a few per continent so players do not repeat games too soon. The Americas pool is the smallest.

## Reports and feedback
**Reports** lists "Should something else count?" reports: the round's statement, the countries the player suggested, their explanation and optional source. Mark each one accepted, rejected or needs investigation, with notes. Reviewing a report never changes the question or any challenge. To act on it, edit the question, which creates a new version for future challenges only. **Feedback** lists messages from the lobby's Feedback and Contact links.

## Countries
The registry: playable status, entity type, continent and the facts available for each country. This page is read-only, because country data comes from the data pipeline (see DATA_SOURCES.md).

## Players and analytics
Players: recent players with language, timezone, attempts, wins, losses, average score and last played date. Analytics (7, 30 or 90 days): registered, new and returning players, challenge starts, completion rate, win rate, average score, a daily active players chart, and event counts.
