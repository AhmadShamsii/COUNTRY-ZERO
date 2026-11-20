import { afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { as, createUser, DB_URL, expectError, playPerfect, pool, randomUUID, roundTruth, rpc, slotChallenge, sql, utcToday } from './helpers';

afterAll(() => pool.end());

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

describe('DB-GAME gameplay, scoring and progression', () => {
  it('DB-GAME-01 start returns round 1 without revealing the hidden country or future rounds', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const view = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    expect(view.status).toBe('in_progress');
    expect(view.current.round_no).toBe(1);
    expect(view.hidden_country_id).toBeNull();
    const text = JSON.stringify(view);
    expect(text).not.toContain('eliminated');
    expect(text).not.toContain('matching');
    const [h] = await sql(`select hidden_country_id from public.challenges where id = $1`, [cid]);
    // active list contains the hidden country (it is still in play) but nothing marks it
    expect(view.current.active_ids).toContain(h.hidden_country_id);
    expect(Object.keys(view.current).sort()).toEqual(['active_ids', 'category_id', 'difficulty', 'is_final', 'round_no', 'statement', 'statement_i18n']);
    expect(view.starting_points).toBe(50);
    expect(view.mistakes_remaining).toBe(50);
    expect(view.kind).toBe('daily');
  });

  it('DB-GAME-02 perfect World play wins with all 50 points and reveals the hidden country; slot 2 unlocks immediately', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const view = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    const done = await playPerfect(u, view.id, cid);
    expect(done.status).toBe('won');
    expect(done.score).toBe(50);
    expect(done.mistakes_remaining).toBe(50);
    const [h] = await sql(`select hidden_country_id from public.challenges where id = $1`, [cid]);
    expect(done.hidden_country_id).toBe(h.hidden_country_id);
    expect(done.remaining_ids).toEqual([h.hidden_country_id]);
    const home = await rpc(u, 'get_home');
    expect(home.cooldown_until).toBeNull();
    expect(home.next.slot).toBe(2);
  });

  it('DB-GAME-03 scoring: missed and incorrect cost 1 each, correct costs 0, all matching countries are eliminated', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const view = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    const t = await roundTruth(cid, 1);
    const wrong = t.active.filter((x) => !t.eliminated.includes(x)).slice(0, 2);
    const pick = [...t.eliminated.slice(1), ...wrong]; // miss one, two incorrect
    const res = await rpc(u, 'submit_round', { p_attempt_id: view.id, p_round_no: 1, p_selected: pick, p_request_id: randomUUID() });
    expect(res.outcome.correct.length).toBe(t.eliminated.length - 1);
    expect(res.outcome.missed).toEqual([t.eliminated[0]]);
    expect(res.outcome.incorrect.sort()).toEqual(wrong.sort());
    expect(res.outcome.points_lost).toBe(3);
    expect(res.attempt.mistakes_remaining).toBe(47);
    const t2 = await roundTruth(cid, 2);
    for (const e of t.eliminated) expect(t2.active).not.toContain(e);
    expect(res.attempt.current.active_ids.sort()).toEqual([...t2.active].sort());
  });

  it('DB-GAME-04 a player loses when points reach exactly zero, and a 12-hour cooldown starts', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 3); // world, 195 countries
    // unlock slots 1 and 2 by finishing them first
    for (const s of [1, 2]) {
      const c = await slotChallenge(today, s);
      const v = await rpc(u, 'start_attempt', { p_challenge_id: c });
      await playPerfect(u, v.id, c);
    }
    const v = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    // set budget so that the first round's loss hits exactly zero
    const t = await roundTruth(cid, 1);
    await sql(`update public.attempts set mistakes_remaining = $2 where id = $1`, [v.id, t.eliminated.length]);
    const res = await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: [], p_request_id: randomUUID() });
    expect(res.attempt.mistakes_remaining).toBe(0);
    expect(res.attempt.status).toBe('lost');
    expect(res.attempt.score).toBe(0);
    // The hidden country is revealed after the attempt ends (win or loss).
    expect(res.attempt.hidden_country_id).toBeTruthy();
    const [st] = await sql(`select cooldown_until > now() + interval '11 hours 59 minutes' as ok, cooldown_reason from public.player_state where user_id = $1`, [u]);
    expect(st).toEqual({ ok: true, cooldown_reason: 'loss' });
  });

  it('DB-GAME-05 losing starts a cooldown that blocks every new official start, including archive dates', async () => {
    const u = await createUser();
    const today = await utcToday();
    const c1 = await slotChallenge(today, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: c1 });
    await sql(`update public.attempts set mistakes_remaining = 1 where id = $1`, [v.id]);
    await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: [], p_request_id: randomUUID() });
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(today, 2) }), 'cooldown_active');
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(addDays(today, -2), 1) }), 'cooldown_active');
    // cooldown expiry: the lost slot is not replayable and the day's later slots stay locked (a loss ends that cycle);
    // a new cycle starts at Challenge 1 of another eligible date.
    await sql(`update public.player_state set cooldown_until = now() - interval '1 second' where user_id = $1`, [u]);
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: c1 }), 'already_attempted');
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(today, 2) }), 'locked_after_loss');
    const v2 = await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(addDays(today, -1), 1) });
    expect(v2.slot).toBe(1);
  });

  it('DB-GAME-06 winning the last challenge of the date starts the cooldown', async () => {
    const u = await createUser();
    const today = await utcToday();
    for (const s of [1, 2, 3]) {
      const c = await slotChallenge(today, s);
      const v = await rpc(u, 'start_attempt', { p_challenge_id: c });
      const done = await playPerfect(u, v.id, c);
      expect(done.status).toBe('won');
    }
    const [st] = await sql(`select cooldown_until > now() as on, cooldown_reason from public.player_state where user_id = $1`, [u]);
    expect(st).toEqual({ on: true, cooldown_reason: 'set_complete' });
  });

  it('DB-GAME-07 slot order is enforced', async () => {
    const u = await createUser();
    const today = await utcToday();
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(today, 2) }), 'locked');
  });

  it('DB-GAME-08 duplicate request ids replay the stored result without rescoring; repeated and out-of-order rounds are rejected', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    const req = randomUUID();
    const sel = (await roundTruth(cid, 1)).eliminated; // a correct round, so the 50-point budget survives it
    const a = await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: sel, p_request_id: req });
    const b = await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: sel, p_request_id: req });
    expect(b.replayed).toBe(true);
    expect(b.attempt.mistakes_remaining).toBe(a.attempt.mistakes_remaining);
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: sel, p_request_id: randomUUID() }), 'round_out_of_order');
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 3, p_selected: [], p_request_id: randomUUID() }), 'round_out_of_order');
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 2, p_selected: [], p_request_id: null }), 'request_id_required');
  });

  it('DB-GAME-09 tampered selections are rejected: eliminated, disabled, unknown or duplicate ids', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    const t = await roundTruth(cid, 1);
    await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: t.eliminated, p_request_id: randomUUID() });
    for (const bad of [[t.eliminated[0]], ['X_KOS'], ['QQQ'], ["FRA'); drop table attempts; --"]]) {
      await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 2, p_selected: bad, p_request_id: randomUUID() }), 'invalid_selection');
    }
    const t2 = await roundTruth(cid, 2);
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 2, p_selected: [t2.active[0], t2.active[0]], p_request_id: randomUUID() }), 'invalid_selection');
  });

  it('DB-GAME-10 submitting to a finished attempt is rejected', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    const done = await playPerfect(u, v.id, cid);
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: done.round_count + 1, p_selected: [], p_request_id: randomUUID() }), 'attempt_finished');
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: cid }), 'already_attempted');
  });

  it('DB-GAME-11 simultaneous submissions from two tabs: exactly one is scored', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    const results = await Promise.allSettled([1, 2, 3].map(() => rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: [], p_request_id: randomUUID() })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rows = await sql(`select count(*)::int n from public.attempt_rounds where attempt_id = $1`, [v.id]);
    expect(rows[0].n).toBe(1);
  });

  it('DB-GAME-12 refresh mid-round / reconnect: start_attempt resumes the same attempt instead of creating a second one', async () => {
    const u = await createUser();
    const today = await utcToday();
    const cid = await slotChallenge(today, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    const again = await rpc(u, 'start_attempt', { p_challenge_id: cid });
    expect(again.id).toBe(v.id);
    const n = await sql(`select count(*)::int n from public.attempts where user_id = $1`, [u]);
    expect(n[0].n).toBe(1);
  });

  it('DB-GAME-13 only one official attempt can be in progress at a time', async () => {
    const u = await createUser();
    const today = await utcToday();
    await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(today, 1) });
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(addDays(today, -1), 1) }), 'other_attempt_in_progress');
  });
});

describe('DB-ARCH archive and seven-day recovery', () => {
  it('DB-ARCH-01 a missed challenge within the 7-day window starts as a recovery attempt', async () => {
    const u = await createUser();
    const today = await utcToday();
    const v = await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(addDays(today, -6), 1) });
    expect(v.is_recovery).toBe(true);
  });
  it('DB-ARCH-02 a challenge older than seven days is rejected', async () => {
    const u = await createUser();
    const today = await utcToday();
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(addDays(today, -7), 1) }), 'expired');
  });
  it('DB-ARCH-03 future challenges cannot be started', async () => {
    const u = await createUser();
    const today = await utcToday();
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(addDays(today, 2), 1) }), 'not_yet_available');
  });
  it('DB-ARCH-04 calendar marks played dates; day detail shows personal results and block reasons', async () => {
    const u = await createUser();
    const today = await utcToday();
    const d = addDays(today, -2);
    const c = await slotChallenge(d, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: c });
    await playPerfect(u, v.id, c);
    const cal = await rpc(u, 'get_calendar', { p_from: addDays(today, -9), p_to: today });
    const day = cal.days.find((x: any) => x.date === d);
    expect(day.attempts).toEqual([{ slot: 1, status: 'won', score: 50 }]);
    const other = cal.days.find((x: any) => x.date === addDays(today, -1));
    expect(other.attempts).toEqual([]);
    const detail = await rpc(u, 'get_day', { p_date: d });
    expect(detail.slots[0].attempt.status).toBe('won');
    expect(detail.slots[0].block_reason).toBe('already_attempted');
    expect(detail.slots[1].block_reason).toBeNull();
    const old = await rpc(u, 'get_day', { p_date: addDays(today, -8) });
    expect(old.slots[0].block_reason).toBe('expired');
    await expectError(rpc(u, 'get_calendar', { p_from: today, p_to: addDays(today, 90) }), 'range_invalid');
  });
  it('DB-ARCH-05 an unfinished attempt can be resumed even after its date leaves the window', async () => {
    const u = await createUser();
    const today = await utcToday();
    const c = await slotChallenge(addDays(today, -6), 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: c });
    // simulate the clock moving forward by shifting the player's timezone far east is not enough; move the date instead
    await sql(`update public.attempts set schedule_date = schedule_date - 3 where id = $1`, [v.id]);
    const again = await rpc(u, 'start_attempt', { p_challenge_id: c });
    expect(again.id).toBe(v.id);
  });
});

describe('DB-TZ timezones', () => {
  it('DB-TZ-01 player_today follows the stored timezone (UTC+14 vs UTC-11 differ by a day)', async () => {
    const east = await createUser({ tz: 'Pacific/Kiritimati' });
    const west = await createUser({ tz: 'Pacific/Pago_Pago' });
    const a = await rpc(east, 'get_home');
    const b = await rpc(west, 'get_home');
    expect(a.today > b.today).toBe(true);
    expect(a.timezone).toBe('Pacific/Kiritimati');
  });
  it('DB-TZ-02 invalid timezones are rejected and changes are limited to once per 24 hours', async () => {
    const u = await createUser();
    await expectError(rpc(u, 'update_profile', { p_display_name: 'Tester', p_language: 'en', p_timezone: 'Mars/Olympus' }), 'timezone_invalid');
    await rpc(u, 'update_profile', { p_display_name: 'Tester', p_language: 'en', p_timezone: 'Asia/Karachi' });
    await expectError(rpc(u, 'update_profile', { p_display_name: 'Tester', p_language: 'en', p_timezone: 'Europe/Paris' }), 'timezone_change_too_soon');
  });
  it('DB-TZ-03 DST zones resolve dates correctly around transitions', async () => {
    const [r] = await sql(`select (timestamptz '2026-03-08 07:30:00+00' at time zone 'America/New_York')::date::text a, (timestamptz '2026-11-01 05:30:00+00' at time zone 'America/New_York')::date::text b`);
    expect(r).toEqual({ a: '2026-03-08', b: '2026-11-01' });
  });
});

describe('DB-SEC security and RLS', () => {
  it('DB-SEC-01 players cannot read answers, hidden countries, facts or other players data', async () => {
    const a = await createUser();
    const b = await createUser();
    const today = await utcToday();
    await rpc(b, 'start_attempt', { p_challenge_id: await slotChallenge(today, 1) });
    const counts = await as({ uid: a }, async (q) => ({
      challenges: (await q(`select count(*)::int n from public.challenges`))[0].n,
      rounds: (await q(`select count(*)::int n from public.challenge_rounds`))[0].n,
      versions: (await q(`select count(*)::int n from public.question_versions`))[0].n,
      questions: (await q(`select count(*)::int n from public.questions`))[0].n,
      facts: (await q(`select count(*)::int n from public.country_facts`))[0].n,
      attempts: (await q(`select count(*)::int n from public.attempts`))[0].n,
      profiles: (await q(`select count(*)::int n from public.profiles`))[0].n,
    }));
    expect(counts).toEqual({ challenges: 0, rounds: 0, versions: 0, questions: 0, facts: 0, attempts: 0, profiles: 1 });
  });
  it('DB-SEC-02 a player cannot access another player attempt by id', async () => {
    const a = await createUser();
    const b = await createUser();
    const v = await rpc(b, 'start_attempt', { p_challenge_id: await slotChallenge(await utcToday(), 1) });
    await expectError(rpc(a, 'get_attempt', { p_attempt_id: v.id }), 'not_found');
    await expectError(rpc(a, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: [], p_request_id: randomUUID() }), 'not_found');
  });
  it('DB-SEC-03 players cannot write scores, attempts, roles or questions directly', async () => {
    const a = await createUser();
    const v = await rpc(a, 'start_attempt', { p_challenge_id: await slotChallenge(await utcToday(), 1) });
    await expectError(as({ uid: a }, (q) => q(`update public.attempts set mistakes_remaining = 100, score = 100 where id = $1`, [v.id])), 'permission denied');
    await expectError(as({ uid: a }, (q) => q(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [a])), 'permission denied');
    await expectError(as({ uid: a }, (q) => q(`insert into public.questions (answer_type) values ('attribute_rule')`)), 'permission denied');
    await expectError(as({ uid: a }, (q) => q(`update public.player_state set cooldown_until = null`)), 'permission denied');
    await expectError(as({ uid: a }, (q) => q(`select public.publish_question_internal(gen_random_uuid(), null)`)), 'permission denied');
    await expectError(as({ uid: a }, (q) => q(`select public.hit_rate_limit('x', 1, 1)`)), 'permission denied');
  });
  it('DB-SEC-04 ordinary players cannot call admin RPCs', async () => {
    const a = await createUser();
    await expectError(rpc(a, 'admin_dashboard'), 'forbidden');
    await expectError(rpc(a, 'admin_generator_pool'), 'forbidden');
    await expectError(rpc(a, 'admin_save_question', { p_id: null, p_data: { answer_type: 'attribute_rule', rule: {} } }), 'forbidden');
    await expectError(rpc(a, 'admin_publish_schedule', { p_date: await utcToday() }), 'forbidden');
  });
  it('DB-SEC-05 anonymous users cannot use gameplay RPCs', async () => {
    await expectError(rpc(null, 'get_home'), 'permission denied');
    await expectError(rpc(null, 'start_attempt', { p_challenge_id: randomUUID() }), 'permission denied');
  });
  it('DB-SEC-06 analytics: only allow-listed events, bounded props, rate limited', async () => {
    await rpc(null, 'track_event', { p_event: 'landing_viewed', p_props: { utm_source: 'test' }, p_anon_id: 'anon-12345678' });
    await expectError(rpc(null, 'track_event', { p_event: 'challenge_won', p_props: {}, p_anon_id: 'anon-12345678' }), 'event_invalid');
    await expectError(rpc(null, 'track_event', { p_event: 'landing_viewed', p_props: { x: 'y'.repeat(2000) }, p_anon_id: 'anon-12345678' }), 'props_invalid');
    const id = `rl-${randomUUID()}`;
    let limited = false;
    for (let i = 0; i < 70 && !limited; i++) {
      try {
        await rpc(null, 'track_event', { p_event: 'landing_viewed', p_props: {}, p_anon_id: id });
      } catch (e: any) {
        limited = String(e.message).includes('rate_limited');
      }
    }
    expect(limited).toBe(true);
  });
  it('DB-SEC-07 challenge snapshots are immutable', async () => {
    const [c] = await sql(`select id from public.challenges limit 1`);
    await expectError(sql(`update public.challenges set hidden_country_id = 'FRA' where id = $1`, [c.id]), 'immutable_record');
    await expectError(sql(`delete from public.challenge_rounds where challenge_id = $1`, [c.id]), 'immutable_record');
  });
  it('DB-SEC-09 category management is admin-only and validated', async () => {
    const player = await createUser();
    await expectError(rpc(player, 'admin_save_category', { p_id: 'sports', p_name: 'Sports', p_names: { en: 'Sports' } }), 'forbidden');
    await expectError(rpc(null, 'admin_save_category', { p_id: 'sports', p_name: 'Sports', p_names: {} }), /permission denied|not_authenticated|forbidden/);
    const admin = await createUser();
    await sql(`insert into public.user_roles (user_id, role, granted_by) values ($1, 'admin', 'test')`, [admin]);
    await expectError(rpc(admin, 'admin_save_category', { p_id: 'Bad Id!', p_name: 'X', p_names: {} }), 'category_id_invalid');
    await rpc(admin, 'admin_save_category', { p_id: 'test_cat_sec09', p_name: 'Test category', p_names: { en: 'Test category' } });
    const [c] = await sql(`select name from public.question_categories where id = 'test_cat_sec09'`);
    expect(c.name).toBe('Test category');
    await sql(`delete from public.question_categories where id = 'test_cat_sec09'`);
  });

  it('DB-SEC-08 leaderboard exposes display names and totals only', async () => {
    const u = await createUser({ name: 'Leader Test' });
    const today = await utcToday();
    const c = await slotChallenge(today, 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: c });
    await playPerfect(u, v.id, c);
    const lb = await rpc(u, 'get_leaderboard', { p_kind: 'daily', p_date: today });
    expect(lb.me.total).toBe(50);
    for (const row of lb.rows) expect(Object.keys(row).sort()).toEqual(['display_name', 'is_me', 'played', 'rank', 'total', 'wins']);
    const wk = await rpc(u, 'get_leaderboard', { p_kind: 'weekly', p_date: today });
    expect(wk.me.total).toBeGreaterThanOrEqual(50);
  });
});

describe('DB-CHAL challenge validation and scheduling', () => {
  const versionIds = async (cid: string) => (await sql(`select question_version_id from public.challenge_rounds where challenge_id = $1 order by round_no`, [cid])).map((r) => r.question_version_id);

  it('DB-CHAL-01 the server recomputes and accepts a valid challenge', async () => {
    const admin = await createUser();
    await sql(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [admin]);
    const [c] = await sql(`select id, mode::text, continent::text, hidden_country_id from public.challenges where mode = 'world' limit 1`);
    const res = await rpc(admin, 'admin_save_challenge', { p: { mode: c.mode, continent: c.continent, hidden_country_id: c.hidden_country_id, question_version_ids: await versionIds(c.id) } });
    expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
    expect(res.id).toBeTruthy();
  });
  it('DB-CHAL-02 tampered challenges are rejected: wrong hidden, Israel hidden, missing final round, reordered difficulty', async () => {
    const admin = await createUser();
    await sql(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [admin]);
    const [c] = await sql(`select id, mode::text, continent::text, hidden_country_id from public.challenges where mode = 'world' limit 1`);
    const ids = await versionIds(c.id);
    const t = await roundTruth(c.id, 1);
    const save = async (p: any) => JSON.stringify(await rpc(admin, 'admin_save_challenge', { p: { mode: c.mode, continent: c.continent, ...p } }));
    expect(await save({ hidden_country_id: t.eliminated[0], question_version_ids: ids })).toContain('round_1_eliminates_hidden');
    expect(await save({ hidden_country_id: 'ISR', question_version_ids: ids })).toContain('hidden_forbidden');
    expect(await save({ hidden_country_id: c.hidden_country_id, question_version_ids: ids.slice(0, -1) })).toMatch(/final_not_single_hidden/);
    expect(await save({ hidden_country_id: 'X_KOS', question_version_ids: ids })).toContain('hidden_not_playable_in_pool');
    expect(await save({ hidden_country_id: c.hidden_country_id, question_version_ids: [...ids].reverse() })).toContain('"ok":false');
    expect(await save({ hidden_country_id: c.hidden_country_id, question_version_ids: ['not-a-uuid'] })).toContain('payload_invalid');
    const failures = await sql(`select count(*)::int n from public.generation_runs where not ok`);
    expect(failures[0].n).toBeGreaterThan(0);
  });
  it('DB-CHAL-03 schedules hold at most three challenges and published days with attempts cannot be unpublished', async () => {
    const admin = await createUser();
    await sql(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [admin]);
    const ids = (await sql(`select id from public.challenges where id not in (select challenge_id from public.schedule_slots) limit 4`)).map((r) => r.id);
    if (ids.length >= 4) await expectError(rpc(admin, 'admin_set_schedule', { p_date: '2031-01-01', p_challenge_ids: ids }), 'max_three_challenges');
    const today = await utcToday();
    const u = await createUser();
    await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(today, 1) });
    await expectError(rpc(admin, 'admin_unpublish_schedule', { p_date: today }), 'schedule_has_attempts');
    await expectError(rpc(admin, 'admin_set_schedule', { p_date: today, p_challenge_ids: [] }), 'schedule_published');
  });
  it('DB-CHAL-04 a question edited after publication does not change existing challenges', async () => {
    const admin = await createUser();
    await sql(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [admin]);
    const [r] = await sql(`select cr.challenge_id, cr.round_no, cr.question_version_id, cr.eliminated_ids, v.question_id from public.challenge_rounds cr join public.question_versions v on v.id = cr.question_version_id join public.questions qq on qq.id = v.question_id where qq.status = 'published' and qq.seed_key like 'gdp%' limit 1`);
    const [q] = await sql(`select * from public.questions where id = $1`, [r.question_id]);
    await rpc(admin, 'admin_save_question', { p_id: q.id, p_data: { ...q, statement: q.statement + ' (edited)', rule: q.rule, explicit_country_ids: q.explicit_country_ids } });
    const [after] = await sql(`select question_version_id, eliminated_ids from public.challenge_rounds where challenge_id = $1 and round_no = $2`, [r.challenge_id, r.round_no]);
    expect(after.question_version_id).toBe(r.question_version_id);
    expect(after.eliminated_ids).toEqual(r.eliminated_ids);
    const [v] = await sql(`select statement from public.question_versions where id = $1`, [r.question_version_id]);
    expect(v.statement).toBe(q.statement);
    // Leave the shared database as we found it, so later runs still see this question as published.
    await sql(`update public.questions set statement = $2, status = 'published' where id = $1`, [q.id, q.statement]);
  });
});

describe('DB-CONN connection loss', () => {
  it('DB-CONN-01 a submission whose client disconnects mid-transaction leaves no partial state', async () => {
    const u = await createUser();
    const c = await slotChallenge(await utcToday(), 1);
    const v = await rpc(u, 'start_attempt', { p_challenge_id: c });
    const client = new pg.Client(DB_URL);
    await client.connect();
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: u, role: 'authenticated' })]);
    await client.query('set local role authenticated');
    const sel = (await roundTruth(c, 1)).eliminated;
    await client.query(`select public.submit_round($1, 1, $2, $3)`, [v.id, sel, randomUUID()]);
    await client.end(); // connection dropped before commit
    const rows = await sql(`select count(*)::int n from public.attempt_rounds where attempt_id = $1`, [v.id]);
    expect(rows[0].n).toBe(0);
    const res = await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: sel, p_request_id: randomUUID() });
    expect(res.attempt.current_round).toBe(2);
  });
});
