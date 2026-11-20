// Feedback email delivery, shared by the send-feedback Edge Function and the tests.
// Pure TypeScript: no Deno or Node APIs, so it runs in both. The caller injects the database
// (queue claim / mark functions) and fetch.
//
// Provider: Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
// Configuration comes only from server-side secrets:
//   RESEND_API_KEY            provider key
//   FEEDBACK_RECIPIENT_EMAIL  where messages go (never returned to callers, never logged)
//   FEEDBACK_FROM_EMAIL       sender, e.g. "Country Zero <feedback@your-domain>" (default: Resend's test sender)

export interface FeedbackRow {
  id: number;
  kind: string;
  category: string;
  message: string;
  reply_email: string | null;
  context: Record<string, string> | null;
  created_at: string;
  delivery_attempts: number;
}

export interface DeliveryConfig {
  apiKey?: string;
  recipient?: string;
  from?: string;
  /** Milliseconds before a provider call is abandoned (treated as a temporary failure). */
  timeoutMs?: number;
}

export interface DeliveryStore {
  claim(limit: number, id?: number): Promise<FeedbackRow[]>;
  mark(id: number, r: { ok: boolean; error?: string; permanent?: boolean; providerId?: string; notConfigured?: boolean }): Promise<string>;
}

export type SendResult = { ok: true; providerId?: string } | { ok: false; permanent: boolean; error: string; notConfigured?: boolean };

const DEFAULT_FROM = 'Country Zero <onboarding@resend.dev>';
const CATEGORY_LABEL: Record<string, string> = { bug: 'Bug report', idea: 'Idea', question: 'Question', content: 'Question content', account: 'Account', other: 'Other' };

/** Removes CR, LF and other control characters so nothing user-supplied can add email headers. */
export const oneLine = (s: string, max = 200) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const EMAIL_RE = /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[A-Za-z]{2,}$/;
export const isEmail = (s: string | null | undefined): s is string => !!s && s.length <= 254 && EMAIL_RE.test(s);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Subject and bodies. The subject uses only fixed labels and the numeric id, never player text. */
export function composeEmail(row: FeedbackRow) {
  const received = new Date(row.created_at as unknown as string).toISOString();
  const kind = row.kind === 'contact' ? 'Contact' : 'Feedback';
  const cat = CATEGORY_LABEL[row.category] ?? 'Other';
  const subject = `[Country Zero] ${kind} #${row.id} · ${cat}`;
  const ctx = Object.entries(row.context ?? {}).map(([k, v]) => `${oneLine(k, 40)}: ${oneLine(String(v), 80)}`);
  const reply = isEmail(row.reply_email) ? row.reply_email : null;
  const lines = [
    `${kind} #${row.id} (${cat})`,
    `Received: ${received}`,
    reply ? `Reply to: ${reply}` : 'No reply address given.',
    ...(ctx.length ? ['', 'Context:', ...ctx] : []),
    '',
    row.message,
  ];
  const text = lines.join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6efe2;font-family:Arial,Helvetica,sans-serif;color:#13222b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px">
<tr><td style="padding:20px 24px;background:#0e9a78;border-radius:16px 16px 0 0;color:#ffffff;font-weight:bold;font-size:18px">Country Zero · ${esc(kind)} #${row.id}</td></tr>
<tr><td style="padding:20px 24px;font-size:14px;line-height:1.5">
<p style="margin:0 0 8px"><strong>Category:</strong> ${esc(cat)}<br><strong>Received:</strong> ${esc(received)}<br>
<strong>Reply to:</strong> ${reply ? esc(reply) : 'not given'}</p>
${ctx.length ? `<p style="margin:0 0 8px;color:#5b6b73;font-size:12px">${ctx.map(esc).join('<br>')}</p>` : ''}
<div style="white-space:pre-wrap;border-top:1px solid #e5ddd0;padding-top:12px">${esc(row.message)}</div>
</td></tr></table></body></html>`;
  return { subject, text, html, replyTo: reply };
}

/** Sends one message through Resend. Classifies failures as temporary (retry) or permanent. */
export async function sendViaResend(row: FeedbackRow, cfg: DeliveryConfig, fetchFn: typeof fetch): Promise<SendResult> {
  if (!cfg.apiKey || !isEmail(cfg.recipient)) return { ok: false, permanent: false, notConfigured: true, error: 'email_not_configured' };
  const mail = composeEmail(row);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs ?? 10_000);
  try {
    const res = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
        // Resend de-duplicates sends with the same key for 24 hours, so a retry after an unclear failure is safe.
        'Idempotency-Key': `feedback-${row.id}`,
      },
      body: JSON.stringify({
        from: oneLine(cfg.from || DEFAULT_FROM),
        to: [cfg.recipient],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
      }),
    });
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      return { ok: true, providerId: typeof body.id === 'string' ? body.id : undefined };
    }
    // 429 and 5xx are temporary; other 4xx (bad key, unverified sender, invalid request) need a person.
    const temporary = res.status === 429 || res.status >= 500;
    const detail = oneLine(await res.text().catch(() => ''), 160);
    return { ok: false, permanent: !temporary, error: `provider_${res.status}${detail ? `: ${detail}` : ''}` };
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    return { ok: false, permanent: false, error: aborted ? 'provider_timeout' : 'provider_unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Claims due messages (or one specific id), sends each once, and records the outcome.
 * Returns only ids and statuses: never the recipient or message text.
 */
export async function deliverDue(store: DeliveryStore, cfg: DeliveryConfig, fetchFn: typeof fetch, opts: { limit?: number; id?: number } = {}) {
  const rows = await store.claim(opts.limit ?? 10, opts.id);
  const results: { id: number; status: string }[] = [];
  for (const row of rows) {
    const r = await sendViaResend(row, cfg, fetchFn);
    const status = r.ok
      ? await store.mark(row.id, { ok: true, providerId: r.providerId })
      : await store.mark(row.id, { ok: false, error: r.error, permanent: r.permanent, notConfigured: r.notConfigured });
    results.push({ id: row.id, status });
  }
  return results;
}
