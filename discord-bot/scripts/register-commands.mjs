// Registers the /kliminate command with Discord. Run once, and again after changing the commands:
//   DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... node discord-bot/scripts/register-commands.mjs
const { DISCORD_APP_ID: app, DISCORD_BOT_TOKEN: token } = process.env;
if (!app || !token) {
  console.error('Set DISCORD_APP_ID and DISCORD_BOT_TOKEN first.');
  process.exit(1);
}
const SUB = 1, STRING = 3, INTEGER = 4, CHANNEL = 7;
const command = {
  name: 'kliminate',
  description: 'The daily Kliminate geography puzzle',
  contexts: [0], // servers only
  options: [
    { type: SUB, name: 'today', description: "Today's puzzle and the link to play" },
    {
      type: SUB,
      name: 'score',
      description: 'Add your result to this server board',
      options: [{ type: STRING, name: 'result', description: 'Paste the text from the Share button', required: true }],
    },
    {
      type: SUB,
      name: 'board',
      description: "This server's standings",
      options: [{ type: STRING, name: 'period', description: 'Today or the last 7 puzzles', choices: [{ name: 'today', value: 'today' }, { name: 'week', value: 'week' }] }],
    },
    {
      type: SUB,
      name: 'setup',
      description: 'Post the daily puzzle in a channel (needs Manage Server)',
      options: [
        { type: CHANNEL, name: 'channel', description: 'Where to post', required: true, channel_types: [0, 5] },
        { type: INTEGER, name: 'hour', description: 'UTC hour, 0 to 23 (default 8)', min_value: 0, max_value: 23 },
      ],
    },
    { type: SUB, name: 'stop', description: 'Stop the daily post (needs Manage Server)' },
  ],
};
const r = await fetch(`https://discord.com/api/v10/applications/${app}/commands`, {
  method: 'PUT',
  headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify([command]),
});
console.log(r.status, await r.text());
if (!r.ok) process.exit(1);
