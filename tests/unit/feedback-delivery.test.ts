import { describe, expect, it } from 'vitest';
import { composeEmail, deliverDue, isEmail, oneLine, sendViaResend, type DeliveryStore, type FeedbackRow } from '../../supabase/functions/_shared/feedback-delivery';

const row = (over: Partial<FeedbackRow> = {}): FeedbackRow => ({
  id: 42,
  kind: 'feedback',
  category: 'bug',
  message: 'The map <b>froze</b> & stopped.\nSecond line.',
  reply_email: 'player@example.com',
  context: { page: '/play/x', language: 'en' },
  created_at: '2026-11-20T10:00:00Z',
  delivery_attempts: 1,
  ...over,
});
const RECIPIENT = 'inbox@example.org';
const cfg = { apiKey: 're_test', recipient: RECIPIENT, from: 'Country Zero <feedback@example.org>' };
const respond = (status: number, body: unknown = {}) => async () => new Response(JSON.stringify(body), { status });

describe('FB-MAIL feedback email delivery', () => {
  it('FB-MAIL-01 the email has a fixed subject, escaped HTML, a plain-text body and no header injection', () => {
    const m = composeEmail(row({ reply_email: 'x@example.com\r\nBcc: evil@example.com' }));
    expect(m.subject).toBe('[Country Zero] Feedback #42 · Bug report');
    expect(m.html).toContain('&lt;b&gt;froze&lt;/b&gt; &amp; stopped.');
    expect(m.html).not.toContain('<b>froze</b>');
    expect(m.text).toContain('The map <b>froze</b> & stopped.\nSecond line.');
    // An address with line breaks is not an address: no reply-to at all.
    expect(m.replyTo).toBeNull();
    expect(oneLine('a\r\nBcc: b')).toBe('a Bcc: b');
    expect(isEmail('player@example.com')).toBe(true);
    expect(isEmail('no-at-sign')).toBe(false);
    expect(isEmail('a@b')).toBe(false);
  });

  it('FB-MAIL-02 a successful send returns the provider id and uses an idempotency key', async () => {
    let seen: RequestInit | undefined;
    const r = await sendViaResend(row(), cfg, (async (_u: string, init?: RequestInit) => {
      seen = init;
      return new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 });
    }) as typeof fetch);
    expect(r).toEqual({ ok: true, providerId: 'msg_1' });
    expect((seen!.headers as Record<string, string>)['Idempotency-Key']).toBe('feedback-42');
    const body = JSON.parse(String(seen!.body));
    expect(body.to).toEqual([RECIPIENT]);
    expect(body.reply_to).toBe('player@example.com');
    expect(body.text).toContain('Second line.');
  });

  it('FB-MAIL-03 429, 5xx, timeouts and network errors are temporary; other 4xx are permanent; missing config is "not configured"', async () => {
    expect(await sendViaResend(row(), cfg, respond(429) as unknown as typeof fetch)).toMatchObject({ ok: false, permanent: false });
    expect(await sendViaResend(row(), cfg, respond(503) as unknown as typeof fetch)).toMatchObject({ ok: false, permanent: false });
    expect(await sendViaResend(row(), cfg, respond(403, { message: 'domain not verified' }) as unknown as typeof fetch)).toMatchObject({ ok: false, permanent: true });
    const hang = ((_u: string, init?: RequestInit) =>
      new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as unknown as typeof fetch;
    expect(await sendViaResend(row(), { ...cfg, timeoutMs: 20 }, hang)).toEqual({ ok: false, permanent: false, error: 'provider_timeout' });
    const boom = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect(await sendViaResend(row(), cfg, boom)).toEqual({ ok: false, permanent: false, error: 'provider_unreachable' });
    expect(await sendViaResend(row(), { recipient: RECIPIENT }, boom)).toMatchObject({ ok: false, notConfigured: true });
    expect(await sendViaResend(row(), { apiKey: 'k', recipient: 'not-an-email' }, boom)).toMatchObject({ ok: false, notConfigured: true });
  });

  it('FB-MAIL-04 a delivery run records each outcome and never returns the recipient or the message', async () => {
    const marks: { id: number; ok: boolean; permanent?: boolean; notConfigured?: boolean }[] = [];
    const store: DeliveryStore = {
      claim: async () => [row({ id: 1 }), row({ id: 2 }), row({ id: 3 })],
      mark: async (id, r) => {
        marks.push({ id, ...r });
        return r.ok ? 'sent' : r.permanent ? 'failed' : 'retrying';
      },
    };
    let n = 0;
    const fetchFn = (async () => new Response('{}', { status: [200, 500, 400][n++] })) as unknown as typeof fetch;
    const out = await deliverDue(store, cfg, fetchFn);
    expect(out).toEqual([
      { id: 1, status: 'sent' },
      { id: 2, status: 'retrying' },
      { id: 3, status: 'failed' },
    ]);
    expect(JSON.stringify(out)).not.toContain(RECIPIENT);
    expect(JSON.stringify(out)).not.toContain('froze');
    expect(marks.map((m) => [m.id, m.ok, !!m.permanent])).toEqual([
      [1, true, false],
      [2, false, false],
      [3, false, true],
    ]);
  });
});
