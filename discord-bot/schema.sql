-- Kliminate Discord companion bot (D1). Apply with: npx wrangler d1 execute kliminate-discord --remote --file=schema.sql
create table if not exists guilds (
  guild_id text primary key,
  channel_id text not null,
  post_hour integer not null default 8,   -- UTC hour of the daily post
  last_posted text                         -- UTC date of the last daily post
);
create table if not exists results (
  guild_id text not null,
  user_id text not null,
  puzzle_no integer not null,
  status text not null,                    -- won | lost
  score integer not null,
  max_score integer not null,
  rounds integer not null,
  squares text not null,
  share_id text not null,
  created_at text not null,
  primary key (guild_id, user_id, puzzle_no)
);
create index if not exists results_by_puzzle on results (guild_id, puzzle_no);
create unique index if not exists results_share on results (guild_id, share_id);
