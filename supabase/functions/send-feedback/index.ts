// Supabase Edge Function: stores a feedback/contact message and emails it to the admin inbox.
//
//   POST { action: "submit", kind, category, message, email?, context?, request_id, hp?, elapsed_ms? }
//        Caller: any signed-in player (guests included). The message is stored first through the
//        submit_feedback_v2 RPC with the caller's own JWT (validation, rate limit, duplicates), then sent.
//        Response: { id, stored: true, delivered: boolean, delivery_status }.
//   POST { action: "process" }
//        Caller: an admin JWT, or the x-cron-secret header matching FEEDBACK_CRON_SECRET.
//        Sends every message that is due (new, waiting for retry, or waiting for configuration).
//
// Secrets (never sent to the browser): RESEND_API_KEY, FEEDBACK_RECIPIENT_EMAIL, FEEDBACK_FROM_EMAIL,
// FEEDBACK_CRON_SECRET (optional). SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Deploy: supabase functions deploy send-feedback
import { createClient } from 'npm:@supabase/supabase-js@2';
import { deliverDue, type DeliveryStore, type FeedbackRow } from '../_shared/feedback-delivery.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const service = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cfg = {
  apiKey: Deno.env.get('RESEND_API_KEY') ?? undefined,
  recipient: Deno.env.get('FEEDBACK_RECIPIENT_EMAIL') ?? undefined,
  from: Deno.env.get('FEEDBACK_FROM_EMAIL') ?? undefined,
};

const store: DeliveryStore = {
  async claim(limit, id) {
    const { data, error } = await service.rpc('feedback_claim_for_delivery', { p_limit: limit, p_id: id ?? null });
    if (error) throw new Error('claim_failed');
    return (data ?? []) as FeedbackRow[];
  },
  async mark(id, r) {
    const { data, error } = await service.rpc('feedback_mark_delivery', {
      p_id: id, p_ok: r.ok, p_error: r.error ?? null, p_permanent: !!r.permanent, p_provider_id: r.providerId ?? null, p_not_configured: !!r.notConfigured,
    });
    if (error) throw new Error('mark_failed');
    return data as string;
  },
};

// Errors the player may see. Anything else becomes a generic code (details stay in the function log, without message text).
const PUBLIC_ERRORS = new Set(['feedback_invalid', 'feedback_too_short', 'feedback_too_long', 'email_invalid', 'rate_limited', 'not_authenticated']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'feedback_invalid' }, 400);
  }
  const auth = req.headers.get('Authorization') ?? '';
  const asCaller = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });

  if (body.action === 'process') {
    const cronSecret = Deno.env.get('FEEDBACK_CRON_SECRET');
    const byCron = !!cronSecret && req.headers.get('x-cron-secret') === cronSecret;
    if (!byCron) {
      const { data: isAdmin } = await asCaller.rpc('is_admin');
      if (isAdmin !== true) return json({ error: 'forbidden' }, 403);
    }
    try {
      const results = await deliverDue(store, cfg, fetch, { limit: 25 });
      return json({ processed: results.length, sent: results.filter((r) => r.status === 'sent').length, results });
    } catch {
      return json({ error: 'delivery_unavailable' }, 503);
    }
  }

  // Submit: store first, with the caller's identity, so validation and limits run in the database.
  const { data, error } = await asCaller.rpc('submit_feedback_v2', {
    p_kind: String(body.kind ?? 'feedback'),
    p_category: String(body.category ?? 'other'),
    p_message: String(body.message ?? ''),
    p_email: typeof body.email === 'string' && body.email.trim() ? body.email : null,
    p_context: body.context && typeof body.context === 'object' ? body.context : {},
    p_request_id: typeof body.request_id === 'string' ? body.request_id : null,
    p_honeypot: typeof body.hp === 'string' ? body.hp : null,
    p_elapsed_ms: typeof body.elapsed_ms === 'number' ? Math.round(body.elapsed_ms) : null,
  });
  if (error) {
    const code = PUBLIC_ERRORS.has(error.message) ? error.message : 'feedback_failed';
    console.error('submit_feedback_v2 failed', code);
    return json({ error: code }, code === 'rate_limited' ? 429 : 400);
  }
  const saved = data as { id: number | null; duplicate: boolean; delivery_status: string };
  if (saved.id == null || saved.delivery_status === 'sent') {
    return json({ id: saved.id, stored: true, delivered: saved.delivery_status === 'sent', delivery_status: saved.delivery_status, duplicate: saved.duplicate });
  }
  // Send this message now; failures are recorded and retried later, and never undo the stored message.
  let status = saved.delivery_status;
  try {
    const [r] = await deliverDue(store, cfg, fetch, { id: saved.id, limit: 1 });
    if (r) status = r.status;
  } catch {
    console.error('delivery attempt failed', saved.id);
  }
  return json({ id: saved.id, stored: true, delivered: status === 'sent', delivery_status: status, duplicate: saved.duplicate });
});
