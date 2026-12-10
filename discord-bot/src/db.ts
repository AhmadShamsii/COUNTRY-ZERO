/** D1 storage: which channel each server wants the daily post in, and the results people posted. */
import type { ResultRow } from './logic';

/** The subset of Cloudflare's D1 binding the bot uses (declared here so the repo needs no Workers types). */
export interface D1 {
  prepare(sql: string): { bind(...values: unknown[]): Stmt } & Stmt;
}
interface Stmt {
  run(): Promise<unknown>;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
}

export interface GuildRow {
  guild_id: string;
  channel_id: string;
  post_hour: number;
  last_posted: string | null;
}

export const setChannel = (db: D1, guild: string, channel: string, hour: number) =>
  db
    .prepare(
      `insert into guilds (guild_id, channel_id, post_hour, last_posted) values (?1, ?2, ?3, null)
       on conflict (guild_id) do update set channel_id = ?2, post_hour = ?3`,
    )
    .bind(guild, channel, hour)
    .run();

export const removeChannel = (db: D1, guild: string) => db.prepare('delete from guilds where guild_id = ?1').bind(guild).run();

export const guildsDue = async (db: D1, hour: number, today: string) =>
  (await db.prepare('select * from guilds where post_hour = ?1 and (last_posted is null or last_posted < ?2)').bind(hour, today).all<GuildRow>()).results;

export const markPosted = (db: D1, guild: string, today: string) => db.prepare('update guilds set last_posted = ?2 where guild_id = ?1').bind(guild, today).run();

/** Saves a result. One per player per puzzle in a server, and a share link counts for only the first person who posts it. */
export async function saveResult(db: D1, guild: string, row: ResultRow & { share_id: string }): Promise<'saved' | 'duplicate' | 'taken'> {
  const owner = await db.prepare('select user_id from results where guild_id = ?1 and share_id = ?2').bind(guild, row.share_id).first<{ user_id: string }>();
  if (owner && owner.user_id !== row.user_id) return 'taken';
  const mine = await db.prepare('select 1 as x from results where guild_id = ?1 and user_id = ?2 and puzzle_no = ?3').bind(guild, row.user_id, row.puzzle_no).first();
  if (mine) return 'duplicate';
  try {
    await db
      .prepare(
      `insert into results (guild_id, user_id, puzzle_no, status, score, max_score, rounds, squares, share_id, created_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
      .bind(guild, row.user_id, row.puzzle_no, row.status, row.score, row.max_score, row.rounds, row.squares, row.share_id, new Date().toISOString())
      .run();
  } catch (e) {
    // Two posts at the same moment: a unique index caught the second one. Say which rule it broke.
    const now = await db.prepare('select user_id from results where guild_id = ?1 and share_id = ?2').bind(guild, row.share_id).first<{ user_id: string }>();
    if (now && now.user_id !== row.user_id) return 'taken';
    const dup = await db.prepare('select 1 as x from results where guild_id = ?1 and user_id = ?2 and puzzle_no = ?3').bind(guild, row.user_id, row.puzzle_no).first();
    if (dup || now) return 'duplicate';
    throw e;
  }
  return 'saved';
}

/** Results in a server for puzzles from..to. */
export const resultsBetween = async (db: D1, guild: string, from: number, to: number) =>
  (await db.prepare('select * from results where guild_id = ?1 and puzzle_no between ?2 and ?3').bind(guild, from, to).all<ResultRow>()).results;
