/**
 * Feedback and contact delivery (migration 11): store first, validate, de-duplicate, rate-limit,
 * queue for email with retries, admin-only access. The delivery run uses the same code as the Edge Function.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { as, createGuest, createUser, expectError, makeAdmin, pool, randomUUID, rpc, sql } from './helpers';
import { deliverDue, type DeliveryStore, type FeedbackRow } from '../functions/_shared/feedback-delivery';

afterAll(() => pool.end());

const submit = (uid: string, over: Record<string, unknown> = {}) =>
  rpc(uid, 'submit_feedback_v2', {
    p_kind: 'feedback',
    p_category: 'idea',
    p_message: `A thoughtful idea ${randomUUID()}`,
    p_email: null,
    p_context: { page: '/', language: 'en' },
    p_request_id: randomUUID(),
    p_honeypot: null,
    p_elapsed_ms: 8000,
    ...over,
  });

// The Edge Function's store, run with database-owner rights (the function uses the service role).
const store = (onlyIds: number[]): DeliveryStore => ({
  async claim(limit, id) {
    // Tests run in parallel: claim only this test's rows.
    const rows: FeedbackRow[] = [];
    for (const one of id != null ? [id] : onlyIds) rows.push(...(await sql<FeedbackRow>(`select * from public.feedback_claim_for_delivery($1, $2)`, [limit, one])));
    return rows.map((r) => ({ ...r, id: Number(r.id) })); // pg returns bigint as text; PostgREST returns a number
  },
  async mark(id, r) {
    const [x] = await sql(`select public.feedback_mark_delivery($1, $2, $3, $4, $5, $6) s`, [id, r.ok, r.error ?? null, !!r.permanent, r.providerId ?? null, !!r.notConfigured]);
    return x.s;
  },
});
const cfg = { apiKey: 're_test', recipient: 'inbox@example.org' };
const ok = (async () => new Response(JSON.stringify({ id: 'msg_ok' }), { status: 200 })) as unknown as typeof fetch;
const fail = (status: number) => (async () => new Response('{}', { status })) as unknown as typeof fetch;
const rowOf = async (id: number) => (await sql(`select * from public.feedback where id = $1`, [id]))[0];

describe('DB-FB feedback and contact', () => {
  it('DB-FB-01 a valid message is stored with category, optional email and context, before any delivery', async () => {
    const g = await createGuest();
    const r = await submit(g, { p_email: 'Player@Example.com', p_context: { page: '/play/abc', mode: 'world', secret: 'dropped' } });
    expect(r.duplicate).toBe(false);
    const row = await rowOf(r.id);
    expect(row).toMatchObject({ kind: 'feedback', category: 'idea', reply_email: 'player@example.com', delivery_status: 'pending', review_status: 'new' });
    expect(row.context).toEqual({ page: '/play/abc', mode: 'world' });
    // Without an email it is still accepted.
    const r2 = await submit(g);
    expect((await rowOf(r2.id)).reply_email).toBeNull();
  });

  it('DB-FB-02 invalid input is refused: short, long, bad email, unknown kind or category; control characters are removed', async () => {
    const u = await createUser();
    await expectError(submit(u, { p_message: 'hey' }), 'feedback_too_short');
    await expectError(submit(u, { p_message: 'x'.repeat(2001) }), 'feedback_too_long');
    await expectError(submit(u, { p_email: 'not-an-email' }), 'email_invalid');
    await expectError(submit(u, { p_email: 'a@example.com\r\nBcc: b@example.com' }), 'email_invalid');
    await expectError(submit(u, { p_kind: 'spam' }), 'feedback_invalid');
    await expectError(submit(u, { p_category: 'nope' }), 'feedback_invalid');
    const r = await submit(u, { p_message: `Line one\u0007\r\nLine two ${randomUUID()}` });
    expect((await rowOf(r.id)).message).toMatch(/^Line one\nLine two /);
    await expectError(rpc(null, 'submit_feedback_v2', { p_kind: 'feedback', p_category: 'idea', p_message: 'Hello there', p_email: null, p_context: {}, p_request_id: null }), /not_authenticated|permission denied/);
  });

  it('DB-FB-03 retries with the same request id, and the same text within 10 minutes, are not stored twice', async () => {
    const u = await createUser();
    const req = randomUUID();
    const msg = `Same message ${randomUUID()}`;
    const a = await submit(u, { p_request_id: req, p_message: msg });
    const b = await submit(u, { p_request_id: req, p_message: msg });
    const c = await submit(u, { p_message: msg });
    expect([b.id, c.id]).toEqual([a.id, a.id]);
    expect([b.duplicate, c.duplicate]).toEqual([true, true]);
    const [{ n }] = await sql(`select count(*)::int n from public.feedback where user_id = $1`, [u]);
    expect(n).toBe(1);
  });

  it('DB-FB-04 spam protection: honeypot and too-fast forms are not stored; more than 5 messages in 10 minutes are rate-limited', async () => {
    const u = await createUser();
    expect((await submit(u, { p_honeypot: 'http://spam.example' })).id).toBeNull();
    expect((await submit(u, { p_elapsed_ms: 300 })).id).toBeNull();
    const [{ n }] = await sql(`select count(*)::int n from public.feedback where user_id = $1`, [u]);
    expect(n).toBe(0);
    for (let i = 0; i < 5; i++) await submit(u);
    await expectError(submit(u), 'rate_limited');
  });

  it('DB-FB-05 a delivery run emails a stored message once and records it as sent', async () => {
    const u = await createUser();
    const { id } = await submit(u);
    const out = await deliverDue(store([id]), cfg, ok, { id });
    expect(out).toEqual([{ id, status: 'sent' }]);
    const row = await rowOf(id);
    expect([row.delivery_status, row.provider_message_id, row.delivery_attempts]).toEqual(['sent', 'msg_ok', 1]);
    expect(row.delivered_at).not.toBeNull();
    // A second run finds nothing to send: no repeated email.
    expect(await deliverDue(store([id]), cfg, ok, { id })).toEqual([]);
  });

  it('DB-FB-06 a temporary failure keeps the message and schedules a retry with backoff; a later run sends it', async () => {
    const u = await createUser();
    const { id } = await submit(u);
    expect(await deliverDue(store([id]), cfg, fail(503), { id })).toEqual([{ id, status: 'retrying' }]);
    let row = await rowOf(id);
    expect(row.delivery_status).toBe('retrying');
    expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 30_000);
    // Not due yet: nothing is claimed.
    expect(await deliverDue(store([id]), cfg, ok, { id })).toEqual([]);
    await sql(`update public.feedback set next_attempt_at = now() where id = $1`, [id]);
    expect(await deliverDue(store([id]), cfg, ok, { id })).toEqual([{ id, status: 'sent' }]);
    row = await rowOf(id);
    expect([row.delivery_status, row.delivery_attempts]).toEqual(['sent', 2]);
  });

  it('DB-FB-07 a permanent failure, and running out of retries, end as "failed"; missing configuration waits without using attempts', async () => {
    const u = await createUser();
    const a = (await submit(u)).id;
    expect(await deliverDue(store([a]), cfg, fail(403), { id: a })).toEqual([{ id: a, status: 'failed' }]);
    const b = (await submit(u)).id;
    for (let i = 0; i < 6; i++) {
      await sql(`update public.feedback set next_attempt_at = now() where id = $1`, [b]);
      await deliverDue(store([b]), cfg, fail(500), { id: b });
    }
    expect((await rowOf(b)).delivery_status).toBe('failed');
    const c = (await submit(u)).id;
    expect(await deliverDue(store([c]), { recipient: 'inbox@example.org' }, ok, { id: c })).toEqual([{ id: c, status: 'not_configured' }]);
    expect((await rowOf(c)).delivery_attempts).toBe(0);
  });

  it('DB-FB-08 only admins can list, review and re-queue; players cannot run the delivery queue', async () => {
    const u = await createUser();
    const { id } = await submit(u);
    await expectError(rpc(u, 'admin_list_feedback'), 'forbidden');
    await expectError(rpc(u, 'admin_update_feedback', { p_id: id, p_review_status: 'resolved', p_note: null }), 'forbidden');
    await expectError(rpc(u, 'feedback_claim_for_delivery', { p_limit: 1, p_id: id }), /permission denied/);
    await expectError(rpc(u, 'feedback_mark_delivery', { p_id: id, p_ok: true }), /permission denied/);
    // Row level security: a player reading the table directly sees nothing, not even their own message.
    expect(await as({ uid: u }, (q) => q(`select id from public.feedback`))).toEqual([]);
    const a = await createUser();
    await makeAdmin(a);
    const list = await rpc(a, 'admin_list_feedback');
    const mine = list.find((f: { id: number }) => f.id === id);
    expect(mine).toMatchObject({ delivery_status: 'pending', review_status: 'new', category: 'idea' });
    // The admin list never carries a recipient address: it is not stored in the database at all.
    expect(Object.keys(mine)).not.toContain('recipient');
    await rpc(a, 'admin_update_feedback', { p_id: id, p_review_status: 'resolved', p_note: 'Thanks, fixed.' });
    expect((await rowOf(id)).review_status).toBe('resolved');
    await deliverDue(store([id]), cfg, fail(403), { id });
    await rpc(a, 'admin_retry_feedback', { p_id: id });
    expect((await rowOf(id)).delivery_status).toBe('pending');
  });

  it('DB-FB-09 the original submit_feedback RPC still works and queues delivery', async () => {
    const u = await createUser();
    const msg = `Old client message ${randomUUID()}`;
    await rpc(u, 'submit_feedback', { p_kind: 'contact', p_message: msg, p_contact: 'me@example.com' });
    const [row] = await sql(`select kind, reply_email, delivery_status from public.feedback where message = $1`, [msg]);
    expect(row).toEqual({ kind: 'contact', reply_email: 'me@example.com', delivery_status: 'pending' });
  });
});
