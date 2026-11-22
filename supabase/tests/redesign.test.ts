/**
 * Rules added in the 2026-11-19 redesign: mode-specific points, final-round "exactly one",
 * win-to-unlock progression, unlimited Continents Mode, guests, sign-in reminders,
 * guest-to-account claims, question reports, feedback and player-facing sources.
 */
import { afterAll, describe, expect, it } from 'vitest';
import {
  as, continentChallengeIds, createGuest, createUser, expectError, loseNow, makeAdmin, playPerfect, pool, randomUUID, roundTruth, rpc, slotChallenge, sql, utcToday,
} from './helpers';

afterAll(() => pool.end());

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/** Plays every round perfectly except the final one, and returns the view at the final round. */
async function toFinalRound(uid: string, attemptId: string, challengeId: string) {
  let view = await rpc(uid, 'get_attempt', { p_attempt_id: attemptId });
  while (view.current_round < view.round_count) {
    const t = await roundTruth(challengeId, view.current_round);
    view = (await rpc(uid, 'submit_round', { p_attempt_id: attemptId, p_round_no: view.current_round, p_selected: t.eliminated, p_request_id: randomUUID() })).attempt;
  }
  return view;
}

describe('DB-RULE scoring, final round and progression', () => {
  it('DB-RULE-01 World challenges start with 50 points and Continents with a quarter of the continent\'s playable countries (server decides)', async () => {
    const u = await createUser();
    const w = await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(await utcToday(), 1) });
    expect([w.mode, w.starting_points, w.mistakes_remaining]).toEqual(['world', 50, 50]);
    const c = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    expect([c.mode, c.kind, c.continent, c.starting_points, c.mistakes_remaining]).toEqual(['continent', 'continent', 'europe', 11, 11]);
    const home = await rpc(u, 'get_home');
    expect(home.budgets).toMatchObject({ world: 50, continent_divisor: 4, continents: { europe: 11, asia_oceania: 16 } });
  });

  it('DB-RULE-02 a final round that leaves zero or several countries is rejected without recording or deducting anything', async () => {
    const u = await createUser();
    const cid = (await continentChallengeIds('africa'))[0];
    const v0 = await rpc(u, 'start_continent_attempt', { p_continent: 'africa' });
    const v = await toFinalRound(u, v0.id, v0.challenge_id);
    const t = await roundTruth(v0.challenge_id, v.current_round);
    expect(cid).toBeTruthy();
    const before = v.mistakes_remaining;
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: v.current_round, p_selected: t.active, p_request_id: randomUUID() }), 'final_must_leave_one');
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: v.current_round, p_selected: t.eliminated.slice(1), p_request_id: randomUUID() }), 'final_must_leave_one');
    await expectError(rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: v.current_round, p_selected: [], p_request_id: randomUUID() }), 'final_must_leave_one');
    const after = await rpc(u, 'get_attempt', { p_attempt_id: v.id });
    expect(after.status).toBe('in_progress');
    expect(after.mistakes_remaining).toBe(before);
    expect(after.history.length).toBe(v.history.length);
    const [{ n }] = await sql(`select count(*)::int n from public.attempt_rounds where attempt_id = $1 and round_no = $2`, [v.id, v.current_round]);
    expect(n).toBe(0);
    // Exactly one: the hidden country -> win and reveal.
    const won = await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: v.current_round, p_selected: t.eliminated, p_request_id: randomUUID() });
    expect(won.attempt.status).toBe('won');
    expect(won.attempt.hidden_country_id).toBeTruthy();
    expect(won.outcome.remaining_count).toBe(1);
  });

  it('DB-RULE-03 leaving a single wrong country in the final round loses even with points left, and reveals the hidden country only after the loss', async () => {
    const u = await createUser();
    const v0 = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    const v = await toFinalRound(u, v0.id, v0.challenge_id);
    const t = await roundTruth(v0.challenge_id, v.current_round);
    const hidden = t.active.find((x) => !t.eliminated.includes(x))!;
    const res = await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: v.current_round, p_selected: [...t.eliminated.slice(1), hidden], p_request_id: randomUUID() });
    expect(res.outcome.points_lost).toBe(2);
    expect(res.attempt.mistakes_remaining).toBeGreaterThan(0);
    expect(res.attempt.status).toBe('lost');
    expect(res.attempt.score).toBe(0);
    // Since the identity upgrade the hidden country is revealed once the attempt has ended (GAME_RULES).
    expect(res.attempt.hidden_country_id).toBe(hidden);
  });

  it('DB-RULE-04 World progression: Challenge 2 opens once Challenge 1 is finished, won or lost; finishing Challenge 3 starts the cooldown', async () => {
    const u = await createUser();
    const today = await utcToday();
    const c1 = await slotChallenge(today, 1);
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(today, 2) }), 'locked');
    const v1 = await rpc(u, 'start_attempt', { p_challenge_id: c1 });
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(today, 2) }), /locked|other_attempt_in_progress/);
    await loseNow(u, v1.id, c1);
    let home = await rpc(u, 'get_home');
    expect(home.next.slot).toBe(2);
    expect(home.cooldown_until).toBeNull();
    const c2 = await slotChallenge(today, 2);
    const v2 = await rpc(u, 'start_attempt', { p_challenge_id: c2 });
    const lost = await loseNow(u, v2.id, c2);
    expect(lost.attempt.status).toBe('lost');
    home = await rpc(u, 'get_home');
    expect(home.cooldown_until).toBeNull();
    expect(home.today_slots[2].block_reason).toBeNull();
    const c3 = await slotChallenge(today, 3);
    const v3 = await rpc(u, 'start_attempt', { p_challenge_id: c3 });
    await loseNow(u, v3.id, c3);
    home = await rpc(u, 'get_home');
    expect(home.cooldown_until).not.toBeNull();
    const [st] = await sql(`select cooldown_reason from public.player_state where user_id = $1`, [u]);
    expect(st.cooldown_reason).toBe('set_complete');
    // The archive cannot bypass the cooldown.
    await expectError(rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(addDays(today, -3), 1) }), 'cooldown_active');
  });

  it('DB-RULE-05 Continents Mode is unlimited, has no cooldown, and is not blocked by the World cooldown', async () => {
    const u = await createUser();
    // Three World games played -> cooldown
    const today = await utcToday();
    for (const s of [1, 2, 3]) {
      const c = await slotChallenge(today, s);
      const w = await rpc(u, 'start_attempt', { p_challenge_id: c });
      await loseNow(u, w.id, c);
    }
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const v = await rpc(u, 'start_continent_attempt', { p_continent: 'americas' });
      expect(seen.has(v.challenge_id)).toBe(false); // a different challenge each time while unplayed ones exist
      seen.add(v.challenge_id);
      const done = i === 1 ? (await loseNow(u, v.id, v.challenge_id)).attempt : await playPerfect(u, v.id, v.challenge_id);
      expect(['won', 'lost']).toContain(done.status);
    }
    const [st] = await sql(`select cooldown_reason from public.player_state where user_id = $1`, [u]);
    expect(st.cooldown_reason).toBe('set_complete'); // still the World one; continent results never set it
    const lb = await rpc(u, 'get_leaderboard', { p_kind: 'daily', p_date: today });
    expect(lb.me.played).toBe(3); // continents do not count on the daily leaderboard
  });

  it('DB-RULE-06 an unfinished continent game resumes for the same continent; another continent ends it as lost and starts fresh', async () => {
    const u = await createUser();
    const a = await rpc(u, 'start_continent_attempt', { p_continent: 'asia_oceania' });
    const again = await rpc(u, 'start_continent_attempt', { p_continent: 'asia_oceania' });
    expect(again.id).toBe(a.id);
    const eu = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    expect(eu.continent).toBe('europe');
    expect(eu.id).not.toBe(a.id);
    const [old] = await sql(`select status, finished_at is not null as done from public.attempts where id = $1`, [a.id]);
    expect(old).toEqual({ status: 'lost', done: true });
    // a daily World challenge can still be played alongside
    const w = await rpc(u, 'start_attempt', { p_challenge_id: await slotChallenge(await utcToday(), 1) });
    expect(w.kind).toBe('daily');
  });

  it('DB-RULE-07 simultaneous starts create one attempt only', async () => {
    const u = await createUser();
    const res = await Promise.allSettled(Array.from({ length: 5 }, () => rpc(u, 'start_continent_attempt', { p_continent: 'africa' })));
    const ids = new Set(res.filter((r) => r.status === 'fulfilled').map((r: any) => r.value.id));
    expect(ids.size).toBe(1);
    const [{ n }] = await sql(`select count(*)::int n from public.attempts where user_id = $1 and status = 'in_progress'`, [u]);
    expect(n).toBe(1);
    const cid = await slotChallenge(await utcToday(), 1);
    const res2 = await Promise.allSettled(Array.from({ length: 5 }, () => rpc(u, 'start_attempt', { p_challenge_id: cid })));
    const ids2 = new Set(res2.filter((r) => r.status === 'fulfilled').map((r: any) => r.value.id));
    expect(ids2.size).toBe(1);
  });

  it('DB-RULE-08 clients cannot set starting points, scores or kinds directly', async () => {
    const u = await createUser();
    const v = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    await expectError(as({ uid: u }, (q) => q(`update public.attempts set mistakes_remaining = 100, starting_points = 100 where id = $1`, [v.id])), /permission denied/);
    await expectError(as({ uid: u }, (q) => q(`insert into public.attempts (user_id, challenge_id, kind, round_count, mistakes_remaining) values ($1, $2, 'continent', 5, 100)`, [u, v.challenge_id])), /permission denied/);
    await expectError(rpc(u, 'mode_budget', { p_mode: 'world' }), /permission denied/);
  });
});

describe('DB-GUEST guests, reminders and account claims', () => {
  it('DB-GUEST-01 a guest can play World and Continents, and is named "Guest …"', async () => {
    const g = await createGuest();
    const home = await rpc(g, 'get_home');
    expect(home.is_guest).toBe(true);
    expect(home.signin_prompt_due).toBe(false);
    const w = await rpc(g, 'start_attempt', { p_challenge_id: await slotChallenge(await utcToday(), 1) });
    expect(w.starting_points).toBe(50);
    const c = await rpc(g, 'start_continent_attempt', { p_continent: 'africa' });
    const [{ n }] = await sql(`select count(*)::int n from public.countries where playable and continent = 'africa'`);
    expect(c.starting_points).toBe(Math.ceil(n / 4));
    const [p] = await sql(`select display_name from public.profiles where user_id = $1`, [g]);
    expect(p.display_name).toMatch(/^Guest [0-9A-F]{4}$/);
    await expectError(rpc(g, 'admin_dashboard'), 'forbidden');
  });

  it('DB-GUEST-02 the sign-in reminder is due after the first completed challenge, then every 3 more after "Later"; never for accounts', async () => {
    const g = await createGuest();
    const due = async () => (await rpc(g, 'get_home')).signin_prompt_due;
    const finishOne = async () => {
      const v = await rpc(g, 'start_continent_attempt', { p_continent: 'europe' });
      await playPerfect(g, v.id, v.challenge_id);
    };
    const opened = await rpc(g, 'start_continent_attempt', { p_continent: 'europe' });
    expect(await due()).toBe(false); // starting or abandoning does not count
    await playPerfect(g, opened.id, opened.challenge_id);
    expect(await due()).toBe(true);
    await rpc(g, 'dismiss_signin_prompt');
    expect(await due()).toBe(false);
    await finishOne();
    await finishOne();
    expect(await due()).toBe(false);
    await finishOne();
    expect(await due()).toBe(true);
    await rpc(g, 'dismiss_signin_prompt');
    expect(await due()).toBe(false);
    // A signed-in player never gets it.
    const u = await createUser();
    const v = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    await playPerfect(u, v.id, v.challenge_id);
    expect((await rpc(u, 'get_home')).signin_prompt_due).toBe(false);
  });

  it('DB-GUEST-03 signing in moves guest progress to the account without duplicates and keeps the later cooldown', async () => {
    const today = await utcToday();
    const g = await createGuest();
    const c1 = await slotChallenge(today, 1);
    const w = await rpc(g, 'start_attempt', { p_challenge_id: c1 });
    await playPerfect(g, w.id, c1);
    const c2 = await slotChallenge(today, 2);
    const w2 = await rpc(g, 'start_attempt', { p_challenge_id: c2 });
    await loseNow(g, w2.id, c2);
    await sql(`update public.player_state set cooldown_until = now() + interval '12 hours', cooldown_reason = 'set_complete' where user_id = $1`, [g]); // guest cooldown
    const cont = await rpc(g, 'start_continent_attempt', { p_continent: 'africa' });
    await playPerfect(g, cont.id, cont.challenge_id);

    const acct = await createUser();
    // The account already played Challenge 1 today: that result must not be duplicated.
    const a1 = await rpc(acct, 'start_attempt', { p_challenge_id: c1 });
    await playPerfect(acct, a1.id, c1);

    await expectError(rpc(acct, 'create_guest_claim'), 'not_guest');
    const token = await rpc(g, 'create_guest_claim');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    await expectError(rpc(g, 'claim_guest_progress', { p_token: token }), 'still_guest');
    const res = await rpc(acct, 'claim_guest_progress', { p_token: token });
    expect(res.moved).toBe(2); // the lost Challenge 2 and the continent game
    await expectError(rpc(acct, 'claim_guest_progress', { p_token: token }), 'claim_invalid'); // single use
    const [{ n }] = await sql(`select count(*)::int n from public.attempts where user_id = $1 and challenge_id = $2`, [acct, c1]);
    expect(n).toBe(1);
    const home = await rpc(acct, 'get_home');
    expect(home.cooldown_until).not.toBeNull(); // linking never resets a cooldown
    expect(home.today_slots[1].attempt_status).toBe('lost');
    await expectError(rpc(acct, 'start_attempt', { p_challenge_id: await slotChallenge(today, 3) }), 'cooldown_active');
  });

  it('DB-GUEST-04 claim tokens cannot be guessed, reused by others or used after expiry', async () => {
    const g = await createGuest();
    const other = await createUser();
    await expectError(rpc(other, 'claim_guest_progress', { p_token: 'not-a-token' }), 'claim_invalid');
    await expectError(rpc(other, 'claim_guest_progress', { p_token: 'a'.repeat(64) }), 'claim_invalid');
    const token = await rpc(g, 'create_guest_claim');
    await sql(`update public.guest_claims set expires_at = now() - interval '1 second' where guest_id = $1`, [g]);
    await expectError(rpc(other, 'claim_guest_progress', { p_token: token }), 'claim_invalid');
    // Players cannot read claim rows.
    await expectError(as({ uid: g }, (q) => q(`select * from public.guest_claims`)), /permission denied/);
  });
});

describe('DB-REP question reports, feedback and sources', () => {
  async function playedRound() {
    const u = await createUser();
    const v = await rpc(u, 'start_continent_attempt', { p_continent: 'europe' });
    const t = await roundTruth(v.challenge_id, 1);
    await rpc(u, 'submit_round', { p_attempt_id: v.id, p_round_no: 1, p_selected: t.eliminated, p_request_id: randomUUID() });
    return { u, v };
  }

  it('DB-REP-01 players can report a submitted round; input is validated and duplicates are refused', async () => {
    const { u, v } = await playedRound();
    const ok = await rpc(u, 'submit_question_report', { p_attempt_id: v.id, p_round_no: 1, p_country_ids: ['FRA', 'DEU', 'FRA'], p_explanation: 'France should count because of overseas regions.', p_source_url: 'https://example.org/source' });
    expect(ok.status).toBe('pending_review');
    const [row] = await sql(`select suggested_country_ids, status, question_version_id is not null as has_version from public.question_reports where id = $1`, [ok.id]);
    expect(row).toEqual({ suggested_country_ids: ['DEU', 'FRA'], status: 'pending_review', has_version: true });
    await expectError(rpc(u, 'submit_question_report', { p_attempt_id: v.id, p_round_no: 1, p_country_ids: [], p_explanation: 'Another one about the same round.', p_source_url: null }), 'already_reported');
    await expectError(rpc(u, 'submit_question_report', { p_attempt_id: v.id, p_round_no: 2, p_country_ids: [], p_explanation: 'Round two has not been played yet.', p_source_url: null }), 'not_found');
    const v2 = await rpc(u, 'get_attempt', { p_attempt_id: v.id });
    expect(v2.status).toBe('in_progress');
    const { u: u2, v: w } = await playedRound();
    await expectError(rpc(u2, 'submit_question_report', { p_attempt_id: w.id, p_round_no: 1, p_country_ids: [], p_explanation: 'short', p_source_url: null }), 'report_explanation_invalid');
    await expectError(rpc(u2, 'submit_question_report', { p_attempt_id: w.id, p_round_no: 1, p_country_ids: ['XXX'], p_explanation: 'Unknown country code here.', p_source_url: null }), 'report_invalid');
    await expectError(rpc(u2, 'submit_question_report', { p_attempt_id: w.id, p_round_no: 1, p_country_ids: [], p_explanation: 'Bad link scheme is refused.', p_source_url: 'javascript:alert(1)' }), 'report_url_invalid');
    // Someone else's attempt cannot be reported against.
    await expectError(rpc(u2, 'submit_question_report', { p_attempt_id: v.id, p_round_no: 1, p_country_ids: [], p_explanation: 'Not my attempt at all.', p_source_url: null }), 'not_found');
  });

  it('DB-REP-02 only admins can read and review reports, and reviewing never changes the question', async () => {
    const { u, v } = await playedRound();
    const r = await rpc(u, 'submit_question_report', { p_attempt_id: v.id, p_round_no: 1, p_country_ids: [], p_explanation: '<script>alert(1)</script> stored as text', p_source_url: null });
    expect(await as({ uid: u }, (q) => q(`select * from public.question_reports`))).toEqual([]);
    await expectError(rpc(u, 'admin_list_question_reports', { p_status: null }), 'forbidden');
    await expectError(rpc(u, 'admin_update_question_report', { p_id: r.id, p_status: 'accepted', p_notes: '' }), 'forbidden');
    const admin = await createUser();
    await makeAdmin(admin);
    const [before] = await sql(`select q.status, q.current_version from public.question_reports r join public.questions q on q.id = r.question_id where r.id = $1`, [r.id]);
    const list = await rpc(admin, 'admin_list_question_reports', { p_status: 'pending_review' });
    const mine = list.find((x: any) => x.id === r.id);
    expect(mine.explanation).toBe('<script>alert(1)</script> stored as text');
    expect(mine.statement).toBeTruthy();
    await rpc(admin, 'admin_update_question_report', { p_id: r.id, p_status: 'needs_investigation', p_notes: 'Check the dataset' });
    await rpc(admin, 'admin_update_question_report', { p_id: r.id, p_status: 'accepted', p_notes: 'Fix in next version' });
    await expectError(rpc(admin, 'admin_update_question_report', { p_id: r.id, p_status: 'deleted', p_notes: '' }), 'status_invalid');
    const [after] = await sql(`select q.status, q.current_version, r.status as rs, r.reviewed_at is not null as reviewed from public.question_reports r join public.questions q on q.id = r.question_id where r.id = $1`, [r.id]);
    expect([after.status, after.current_version]).toEqual([before.status, before.current_version]);
    expect([after.rs, after.reviewed]).toEqual(['accepted', true]);
  });

  it('DB-REP-03 feedback is stored for admins only and validated', async () => {
    const g = await createGuest();
    await rpc(g, 'submit_feedback', { p_kind: 'feedback', p_message: 'Love the map!', p_contact: null });
    await expectError(rpc(g, 'submit_feedback', { p_kind: 'feedback', p_message: 'no', p_contact: null }), 'feedback_too_short' /* more precise code since migration 11 */);
    await expectError(rpc(g, 'admin_list_feedback'), 'forbidden');
    const admin = await createUser();
    await makeAdmin(admin);
    const list = await rpc(admin, 'admin_list_feedback');
    expect(list.some((f: any) => f.message === 'Love the map!')).toBe(true);
  });

  it('DB-SRC-01 player-facing source links never point at code repositories', async () => {
    const u = await createUser();
    for (const cont of ['europe', 'africa', 'americas', 'asia_oceania']) {
      const v = await rpc(u, 'start_continent_attempt', { p_continent: cont });
      const done = await playPerfect(u, v.id, v.challenge_id);
      for (const h of done.history) {
        if (h.source_url) expect(h.source_url).not.toMatch(/github\.com/i);
        expect(h.source_name).toBeTruthy();
      }
    }
    const rows = await sql(`select url from public.data_sources where url ~* 'github'`);
    expect(rows).toEqual([]);
  });
});
