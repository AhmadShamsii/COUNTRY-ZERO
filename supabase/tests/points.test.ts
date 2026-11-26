/**
 * Points system: fixed since migration 36 (World 100 since migration 39, 80 in 36; every region 25); before that Continents used ceil(playable / 4) from the
 * registry, computed once when a game starts; -1 per miss and per wrong pick; never below 0; no time penalty.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { createGuest, createUser, expectError, pool, randomUUID, roundTruth, rpc, slotChallenge, sql, utcToday } from './helpers';

afterAll(() => pool.end());

const playable = async (c: string) => (await sql<{ n: number }>(`select count(*)::int n from public.countries where playable and continent = $1`, [c]))[0].n;

describe('DB-PTS points system', () => {
  it('DB-PTS-01 World starts at 100; every region starts at a fixed 25; every playable country is in exactly one region', async () => {
    const u = await createUser();
    const w = await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(await utcToday(), 1) });
    expect(w.starting_points).toBe(100);
    const info = await rpc(null, 'starting_points_info');
    expect(info).toEqual({ world: 100, continents: { asia: 25, europe: 25, africa: 25, americas_oceania: 25 } });
    const [{ n: total }] = await sql(`select count(*)::int n from public.countries where playable`);
    let sum = 0;
    for (const c of ['africa', 'americas_oceania', 'asia', 'europe']) sum += await playable(c);
    expect(sum).toBe(total);
    const [{ n: oce }] = await sql(`select count(*)::int n from public.countries where continent = 'americas_oceania' and id in ('AUS','NZL','FJI','PNG')`);
    expect(oce).toBe(4);
    // Disabled entities are in the countries table but never counted.
    const [{ n: disabled }] = await sql(`select count(*)::int n from public.countries where not playable`);
    expect(disabled).toBeGreaterThan(0);
    for (const c of ['africa', 'americas_oceania', 'asia', 'europe']) {
      const g = await createGuest();
      const a = await rpc(g, 'start_continent_attempt', { p_continent: c });
      expect([a.starting_points, a.mistakes_remaining]).toEqual([info.continents[c], info.continents[c]]);
    }
  });

  it('DB-PTS-02 starting points are fixed for the game: eliminations and reopening the game do not alter them', async () => {
    const u = await createUser();
    const a = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    const t = await roundTruth(a.challenge_id, 1);
    const after = await rpc(u, 'submit_round', { p_attempt_id: a.id, p_round_no: 1, p_selected: t.eliminated, p_request_id: randomUUID() });
    expect(after.attempt.starting_points).toBe(25);
    expect(after.attempt.mistakes_remaining).toBe(25);
    // Reopening the game reads the stored values back; nothing is recomputed.
    const reopened = await rpc(u, 'get_attempt', { p_attempt_id: a.id });
    expect([reopened.starting_points, reopened.mistakes_remaining, reopened.current_round]).toEqual([25, 25, 2]);
  });

  it('DB-PTS-03 each miss and each wrong pick cost exactly one point; correct picks cost nothing; same rule in both modes', async () => {
    for (const mode of ['world', 'continent'] as const) {
      const u = await createUser();
      const a = mode === 'world'
        ? await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(await utcToday(), 1) })
        : await rpc(u, 'start_continent_attempt', { p_continent: 'asia' });
      const t = await roundTruth(a.challenge_id, 1);
      const wrong = t.active.filter((c: string) => !t.eliminated.includes(c)).slice(0, 2);
      // keep all matches but one, add two wrong picks: 1 miss + 2 wrong = 3 points
      const sel = [...t.eliminated.slice(1), ...wrong];
      const r = await rpc(u, 'submit_round', { p_attempt_id: a.id, p_round_no: 1, p_selected: sel, p_request_id: randomUUID() });
      expect([r.outcome.missed.length, r.outcome.incorrect.length, r.outcome.points_lost]).toEqual([1, 2, 3]);
      expect(r.attempt.mistakes_remaining).toBe(a.starting_points - 3);
    }
  });

  it('DB-PTS-04 time never affects points', async () => {
    const u = await createUser();
    const a = await rpc(u, 'start_continent_attempt', { p_continent: 'africa' });
    // Pretend the game started two hours ago.
    await sql(`update public.attempts set started_at = now() - interval '2 hours' where id = $1`, [a.id]);
    const t = await roundTruth(a.challenge_id, 1);
    const r = await rpc(u, 'submit_round', { p_attempt_id: a.id, p_round_no: 1, p_selected: t.eliminated, p_request_id: randomUUID() });
    expect(r.outcome.points_lost).toBe(0);
    expect(r.attempt.mistakes_remaining).toBe(a.starting_points);
  });

  it('DB-PTS-05 points never go below zero, and reaching zero ends the game as a loss', async () => {
    const u = await createUser();
    const a = await rpc(u, 'start_continent_attempt', { p_continent: 'americas_oceania' });
    await sql(`update public.attempts set mistakes_remaining = 1 where id = $1`, [a.id]);
    const t = await roundTruth(a.challenge_id, 1);
    const r = await rpc(u, 'submit_round', { p_attempt_id: a.id, p_round_no: 1, p_selected: [], p_request_id: randomUUID() });
    expect(t.eliminated.length).toBeGreaterThan(1);
    expect(r.attempt.mistakes_remaining).toBe(0);
    expect(r.attempt.status).toBe('lost');
    await expectError(rpc(u, 'submit_round', { p_attempt_id: a.id, p_round_no: 2, p_selected: [], p_request_id: randomUUID() }), /./);
  });

  it('DB-PTS-06 the internal starting-points helper is not callable by players', async () => {
    const u = await createUser();
    await expectError(rpc(u, 'continent_starting_points', { p_continent: 'europe' }), /permission denied|Could not find|not exist/);
  });
});
