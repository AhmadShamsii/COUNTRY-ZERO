/**
 * Database integration test helpers. Tests run against the local Postgres used by
 * the local Supabase stack (pnpm local:start && pnpm local:reset). Requests are
 * executed exactly like PostgREST executes them: `set role authenticated` plus the
 * JWT claims in `request.jwt.claims`, so RLS and grants are exercised for real.
 */
import pg from 'pg';
import { randomUUID } from 'node:crypto';

export const DB_URL = process.env.TEST_DB_URL ?? 'postgresql://postgres@127.0.0.1:54322/postgres';
export const pool = new pg.Pool({ connectionString: DB_URL, max: 8 });

export async function sql<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query(text, params);
  return r.rows as T[];
}

export async function createUser(opts: { tz?: string; name?: string } = {}): Promise<string> {
  const id = randomUUID();
  const email = `t-${id.slice(0, 8)}@example.test`;
  await sql(
    `insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
     values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, $3, '{}', now(), now())`,
    [id, email, JSON.stringify({ display_name: opts.name ?? `Tester ${id.slice(0, 4)}`, timezone: opts.tz ?? 'UTC' })],
  );
  return id;
}

export async function makeAdmin(uid: string) {
  await sql(`insert into public.user_roles (user_id, role, granted_by) values ($1, 'admin', 'test') on conflict do nothing`, [uid]);
}

type Role = { uid: string | null };
/** Runs fn inside a transaction as `authenticated` (uid) or `anon` (uid = null). */
export async function as<T>(who: Role, fn: (q: (text: string, params?: unknown[]) => Promise<any[]>) => Promise<T>, opts: { commit?: boolean } = {}): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const claims = who.uid ? { sub: who.uid, role: 'authenticated', aud: 'authenticated' } : { role: 'anon' };
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await client.query(`set local role ${who.uid ? 'authenticated' : 'anon'}`);
    const q = async (text: string, params: unknown[] = []) => (await client.query(text, params)).rows;
    const result = await fn(q);
    await client.query(opts.commit === false ? 'rollback' : 'commit');
    return result;
  } catch (e) {
    await client.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

export const rpc = async (uid: string | null, fn: string, args: Record<string, unknown> = {}) => {
  const names = Object.keys(args);
  const text = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`;
  const rows = await as({ uid }, (q) => q(text, Object.values(args)));
  return rows[0].r;
};

export async function expectError(p: Promise<unknown>, match: RegExp | string) {
  try {
    await p;
  } catch (e: any) {
    const msg = String(e.message ?? e);
    if (typeof match === 'string' ? msg.includes(match) : match.test(msg)) return msg;
    throw new Error(`Expected error ${match} but got: ${msg}`, { cause: e });
  }
  throw new Error(`Expected error ${match} but call succeeded`);
}

/** Today's schedule date for a UTC player. */
export async function utcToday(): Promise<string> {
  const [r] = await sql(`select (now() at time zone 'UTC')::date::text as d`);
  return r.d;
}

export async function slotChallenge(date: string, slot: number): Promise<string> {
  const [r] = await sql(`select challenge_id from public.schedule_slots where schedule_date = $1 and slot = $2`, [date, slot]);
  if (!r) throw new Error(`no challenge for ${date} slot ${slot}`);
  return r.challenge_id;
}

export async function roundTruth(challengeId: string, roundNo: number) {
  const [r] = await sql(`select active_before, eliminated_ids from public.challenge_rounds where challenge_id = $1 and round_no = $2`, [challengeId, roundNo]);
  return { active: r.active_before as string[], eliminated: r.eliminated_ids as string[] };
}

/** Plays an attempt perfectly to the end. */
export async function playPerfect(uid: string, attemptId: string, challengeId: string) {
  let view = await rpc(uid, 'get_attempt', { p_attempt_id: attemptId });
  while (view.status === 'in_progress') {
    const truth = await roundTruth(challengeId, view.current_round);
    const res = await rpc(uid, 'submit_round', { p_attempt_id: attemptId, p_round_no: view.current_round, p_selected: truth.eliminated, p_request_id: randomUUID() });
    view = res.attempt;
  }
  return view;
}

export { randomUUID };
