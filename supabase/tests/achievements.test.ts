/**
 * Achievements (migration 50): unlocks are computed on the server from finished attempts only, are granted
 * once, survive guest claims, and never change scoring. Helpers are not callable by players.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { as, continentChallengeIds, createGuest, createUser, expectError, loseNow, playPerfect, pool, randomUUID, roundTruth, rpc, slotChallenge, sql, utcToday } from './helpers';

afterAll(() => pool.end());

const unlocked = async (uid: string) =>
  (await sql<{ achievement_id: string; n: number }>(`select achievement_id, count(*)::int n from public.player_achievements where user_id = $1 group by 1`, [uid]));
const ids = async (uid: string) => (await unlocked(uid)).map((r) => r.achievement_id).sort();

async function winWorld(uid: string, slot = 1) {
  const c = await slotChallenge(await utcToday(), slot);
  const a = await rpc(uid, 'start_attempt', { p_challenge_id: c });
  return playPerfect(uid, a.id, c);
}
async function winContinent(uid: string, continent: string) {
  const a = await rpc(uid, 'start_continent_attempt', { p_continent: continent });
  return playPerfect(uid, a.id, a.challenge_id);
}

describe('DB-ACH achievements', () => {
  it('DB-ACH-01 a World win unlocks First Victory, World and Perfect badges once, linked to the game', async () => {
    const u = await createUser();
    expect(await ids(u)).toEqual([]);
    const won = await winWorld(u);
    expect(won.status).toBe('won');
    expect(won.score).toBe(won.starting_points); // scoring unchanged: a perfect game keeps every point
    const got = await ids(u);
    expect(got).toEqual(expect.arrayContaining(['first_victory', 'world_first', 'perfect_survivor', 'perfect_planet']));
    expect(got).not.toContain('wins_10');
    const [row] = await sql(`select attempt_id, seen_at from public.player_achievements where user_id = $1 and achievement_id = 'first_victory'`, [u]);
    expect(row.attempt_id).toBe(won.id);
    expect(row.seen_at).toBeNull();
    // A second win never duplicates an unlock.
    await winWorld(u, 2);
    expect((await unlocked(u)).every((r) => r.n === 1)).toBe(true);
    const view = await rpc(u, 'get_my_achievements');
    const w10 = view.items.find((i: any) => i.id === 'wins_10');
    expect([w10.progress, w10.target, w10.unlocked_at]).toEqual([2, 10, null]);
    expect(view.items.length).toBeGreaterThanOrEqual(30);
  });

  it('DB-ACH-02 three daily wins on one date unlock Triple Triumph; three wins in a row unlock On a Roll', async () => {
    const u = await createUser();
    for (const s of [1, 2, 3]) await winWorld(u, s);
    expect(await ids(u)).toEqual(expect.arrayContaining(['triple_triumph', 'on_a_roll']));
  });

  it('DB-ACH-03 a loss unlocks no victory badge and breaks the win run', async () => {
    const u = await createUser();
    const c = await slotChallenge(await utcToday(), 1);
    const a = await rpc(u, 'start_attempt', { p_challenge_id: c });
    const r = await loseNow(u, a.id, c);
    expect(r.attempt.status).toBe('lost');
    expect(await ids(u)).toEqual([]);
    const m = await sql(`select public.achievement_metrics($1) m`, [u]);
    expect(m[0].m.games).toBe(1);
    expect(m[0].m.wins).toBe(0);
  });

  it('DB-ACH-04 a region win unlocks that region; Last Stand needs exactly one point left', async () => {
    const u = await createUser();
    await winContinent(u, 'asia');
    expect(await ids(u)).toContain('asia_conqueror');
    expect(await ids(u)).not.toContain('europe_conqueror');
    // Last Stand: reach the final round with one point and finish without a mistake.
    const [cid] = await continentChallengeIds('europe');
    expect(cid).toBeTruthy();
    const a = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    let view = a;
    while (view.current_round < view.round_count) {
      const t = await roundTruth(a.challenge_id, view.current_round);
      view = (await rpc(u, 'submit_round', { p_attempt_id: a.id, p_round_no: view.current_round, p_selected: t.eliminated, p_request_id: randomUUID() })).attempt;
    }
    await sql(`update public.attempts set mistakes_remaining = 1 where id = $1`, [a.id]);
    const done = await playPerfect(u, a.id, a.challenge_id);
    expect([done.status, done.score]).toEqual(['won', 1]);
    expect(await ids(u)).toEqual(expect.arrayContaining(['europe_conqueror', 'last_stand', 'narrow_escape']));
    const p = await rpc(u, 'get_my_profile');
    expect(p.continent_won).toBe(2);
    expect(p.regions.map((r: any) => r.continent)).toEqual(['asia', 'europe', 'africa', 'americas_oceania']);
    expect(p.regions[1]).toMatchObject({ played: 1, won: 1, best_score: 1 });
    expect(p.history[0]).toMatchObject({ attempt_id: a.id, status: 'won', score: 1, continent: 'europe' });
  });

  it('DB-ACH-05 players cannot write unlocks or call the helpers; anon cannot read their data', async () => {
    const u = await createUser();
    await expectError(as({ uid: u }, (q) => q(`insert into public.player_achievements (user_id, achievement_id) values ($1, 'wins_100')`, [u])), 'permission denied');
    await expectError(as({ uid: u }, (q) => q(`select public.evaluate_achievements($1)`, [u])), 'permission denied');
    await expectError(as({ uid: u }, (q) => q(`select public.achievement_metrics($1)`, [u])), 'permission denied');
    await expectError(as({ uid: u }, (q) => q(`select public.player_streak($1)`, [u])), 'permission denied');
    for (const fn of ['get_my_achievements()', 'get_my_profile()', `set_featured_achievement('wins_10')`, `mark_achievements_seen('{}')`]) {
      await expectError(as({ uid: null }, (q) => q(`select public.${fn}`)), 'permission denied');
    }
    // Definitions are public.
    const defs = await as({ uid: null }, (q) => q(`select count(*)::int n from public.achievements`));
    expect(defs[0].n).toBeGreaterThanOrEqual(30);
  });

  it('DB-ACH-06 only an unlocked badge can be featured; seen flags clear the popup queue', async () => {
    const u = await createUser();
    await expectError(rpc(u, 'set_featured_achievement', { p_id: 'world_first' }), 'achievement_locked');
    await winWorld(u);
    expect(await rpc(u, 'set_featured_achievement', { p_id: 'world_first' })).toBe('world_first');
    let v = await rpc(u, 'get_my_achievements');
    expect(v.featured).toBe('world_first');
    expect(v.items.filter((i: any) => i.unlocked_at && !i.seen).length).toBeGreaterThan(0);
    const n = await rpc(u, 'mark_achievements_seen', { p_ids: v.items.map((i: any) => i.id) });
    expect(n).toBeGreaterThan(0);
    v = await rpc(u, 'get_my_achievements');
    expect(v.items.filter((i: any) => i.unlocked_at && !i.seen)).toEqual([]);
    expect(await rpc(u, 'set_featured_achievement', { p_id: null })).toBeNull();
  });

  it('DB-ACH-07 guest badges move to the account on claim, keeping their dates', async () => {
    const g = await createGuest();
    await winContinent(g, 'africa');
    const [before] = await sql(`select unlocked_at from public.player_achievements where user_id = $1 and achievement_id = 'africa_conqueror'`, [g]);
    expect(before).toBeTruthy();
    const acct = await createUser();
    const token = await rpc(g, 'create_guest_claim');
    await rpc(acct, 'claim_guest_progress', { p_token: token });
    const [after] = await sql(`select unlocked_at from public.player_achievements where user_id = $1 and achievement_id = 'africa_conqueror'`, [acct]);
    expect(after.unlocked_at.toISOString()).toBe(before.unlocked_at.toISOString());
    expect(await ids(acct)).toEqual(expect.arrayContaining(['first_victory', 'africa_conqueror']));
  });

  it('DB-ACH-09 guest badges move even when the claim moves no attempts', async () => {
    const today = await utcToday();
    const c1 = await slotChallenge(today, 1);
    const g = await createGuest();
    const ga = await rpc(g, 'start_attempt', { p_challenge_id: c1 });
    await playPerfect(g, ga.id, c1);
    const acct = await createUser();
    const aa = await rpc(acct, 'start_attempt', { p_challenge_id: c1 });
    const lost = await loseNow(acct, aa.id, c1);
    expect(lost.attempt.status).toBe('lost');
    expect(await ids(acct)).toEqual([]);
    const token = await rpc(g, 'create_guest_claim');
    const res = await rpc(acct, 'claim_guest_progress', { p_token: token });
    expect(res.moved).toBe(0);
    expect(await ids(acct)).toEqual(expect.arrayContaining(['first_victory', 'world_first', 'perfect_survivor']));
  });

  it('DB-ACH-10 country: auto-detection fills an empty field only; ISO2 or ISO3; invalid codes rejected', async () => {
    const g = await createGuest();
    expect(await rpc(g, 'set_my_country', { p_country: 'pk', p_auto: true })).toBe('PAK');
    expect(await rpc(g, 'set_my_country', { p_country: 'FR', p_auto: true })).toBe('PAK'); // never overrides
    expect(await rpc(g, 'set_my_country', { p_country: 'FRA' })).toBe('FRA'); // the player's own choice
    await expectError(rpc(g, 'set_my_country', { p_country: 'ZZ' }), 'invalid_country');
    await expectError(as({ uid: null }, (q) => q(`select public.set_my_country('PAK')`)), 'permission denied');
  });

  it('DB-ACH-08 the evaluation is idempotent and earned badges stay when targets are re-checked', async () => {
    const u = await createUser();
    await winWorld(u);
    const first = await ids(u);
    const [{ n }] = await sql(`select public.evaluate_achievements($1) n`, [u]);
    expect(n).toBe(0);
    expect(await ids(u)).toEqual(first);
  });
});

describe('DB-LB leaderboard and public profiles', () => {
  it('DB-LB-01 ranks by wins first, then accuracy', async () => {
    const today = await utcToday();
    const [c1, c2] = [await slotChallenge(today, 1), await slotChallenge(today, 2)];
    // Two wins, low accuracy (accuracy forced down on the stored counts of finished games).
    const two = await createUser({ name: 'Two Wins' });
    for (const c of [c1, c2]) {
      const a = await rpc(two, 'start_attempt', { p_challenge_id: c });
      await playPerfect(two, a.id, c);
    }
    await sql(`update public.attempts set missed_count = missed_count + 50 where user_id = $1`, [two]);
    // One win, perfect accuracy.
    const one = await createUser({ name: 'One Win' });
    const a = await rpc(one, 'start_attempt', { p_challenge_id: c1 });
    await playPerfect(one, a.id, c1);
    const lb = await rpc(one, 'get_leaderboard', { p_kind: 'daily', p_date: today });
    const rTwo = lb.rows.find((r: any) => r.display_name === 'Two Wins');
    const rOne = lb.rows.find((r: any) => r.display_name === 'One Win');
    expect(rTwo.accuracy).toBeLessThan(100);
    expect(rOne.accuracy).toBe(100);
    expect(rTwo.rank).toBeLessThan(rOne.rank);
    expect(lb.me.rank).toBe(rOne.rank);
  });

  it('DB-LB-02 a public profile is read-only and hides private details', async () => {
    const owner = await createUser({ name: 'Public Owner' });
    await sql(`update public.profiles set country = 'PAK' where user_id = $1`, [owner]);
    const c = await slotChallenge(await utcToday(), 1);
    const at = await rpc(owner, 'start_attempt', { p_challenge_id: c });
    await playPerfect(owner, at.id, c);
    await rpc(owner, 'set_featured_achievement', { p_id: 'first_victory' });
    const [{ public_id }] = await sql(`select public_id from public.profiles where user_id = $1`, [owner]);
    const viewer = await createGuest();
    const p = await rpc(viewer, 'get_public_profile', { p_player_id: public_id });
    expect(p).toMatchObject({ display_name: 'Public Owner', country: 'PAK', is_me: false, featured: 'first_victory', won: 1 });
    expect(p.badges.map((b: any) => b.id)).toContain('first_victory');
    const text = JSON.stringify(p);
    expect(text).not.toContain(owner);
    expect(text).not.toContain(at.id);
    for (const k of ['email', 'timezone', 'language', 'user_id']) expect(Object.keys(p)).not.toContain(k);
    expect(Object.keys(p.history[0])).not.toContain('attempt_id');
    await expectError(rpc(viewer, 'get_public_profile', { p_player_id: 'nope' }), 'player_not_found');
    await expectError(as({ uid: null }, (q) => q(`select public.get_public_profile($1)`, [public_id])), 'permission denied');
    await expectError(as({ uid: viewer }, (q) => q(`select public.profile_stats($1)`, [owner])), 'permission denied');
  });
});

describe('DB-AV avatars and paged history', () => {
  it('DB-AV-01 every player starts on the neutral avatar and can pick one of the 20', async () => {
    const u = await createUser({ name: 'Avatar Owner' });
    const g = await createGuest();
    const [{ avatar }] = await sql(`select avatar from public.profiles where user_id = $1`, [u]);
    const [{ avatar: ga }] = await sql(`select avatar from public.profiles where user_id = $1`, [g]);
    expect([avatar, ga]).toEqual(['explorer', 'explorer']);
    expect(await rpc(u, 'set_my_avatar', { p_avatar: 'volcano' })).toBe('volcano');
    await expectError(rpc(u, 'set_my_avatar', { p_avatar: 'dragon' }), 'invalid_avatar');
    const [{ public_id }] = await sql(`select public_id from public.profiles where user_id = $1`, [u]);
    expect((await rpc(g, 'get_public_profile', { p_player_id: public_id })).avatar).toBe('volcano');
    await expectError(as({ uid: null }, (q) => q(`select public.set_my_avatar('globe')`)), 'permission denied');
  });

  it('DB-AV-02 game history comes a page at a time, newest first, own games only', async () => {
    const u = await createUser();
    const c = await slotChallenge(await utcToday(), 1);
    const a = await rpc(u, 'start_attempt', { p_challenge_id: c });
    await playPerfect(u, a.id, c);
    for (const k of ['asia', 'europe']) {
      const x = await rpc(u, 'start_continent_attempt', { p_continent: k });
      await loseNow(u, x.id, x.challenge_id);
    }
    const p1 = await rpc(u, 'get_my_history', { p_offset: 0, p_limit: 2 });
    const p2 = await rpc(u, 'get_my_history', { p_offset: 2, p_limit: 2 });
    expect(p1.total).toBe(3);
    expect(p1.items).toHaveLength(2);
    expect(p2.items).toHaveLength(1);
    expect(p2.items[0].attempt_id).toBe(a.id);
    expect(p1.items[0].finished_at >= p1.items[1].finished_at).toBe(true);
    const other = await createUser();
    expect((await rpc(other, 'get_my_history', { p_offset: 0, p_limit: 10 })).total).toBe(0);
  });
});
