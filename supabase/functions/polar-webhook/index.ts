// Supabase Edge Function: Polar webhook. Each paid order of the Kliminate Supporter Pack (one-time or a
// monthly renewal) is recorded through record_supporter_order, which unlocks the Supporter badge.
//
//   POST (from Polar) with Standard Webhooks headers: webhook-id, webhook-timestamp, webhook-signature.
//   Only order.paid is acted on; every other event is acknowledged and ignored.
//
// Secret: POLAR_WEBHOOK_SECRET (the endpoint's secret from Polar, starts with whsec_).
// Deploy: supabase functions deploy polar-webhook --no-verify-jwt   (Polar sends no Supabase JWT)
import { createClient } from 'npm:@supabase/supabase-js@2';

const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const SECRET = Deno.env.get('POLAR_WEBHOOK_SECRET') ?? '';
const enc = new TextEncoder();

const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
function fromB64(s: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * Standard Webhooks signature check. Polar has used two key schemes: the base64 part after "whsec_"
 * (secrets made since September 2026) and the UTF-8 bytes of the whole secret (older ones). Both are tried.
 */
export async function verify(secret: string, id: string, ts: string, body: string, header: string, now = Date.now()): Promise<boolean> {
  if (!secret || !id || !ts || !header) return false;
  if (Math.abs(now / 1000 - Number(ts)) > 5 * 60) return false;
  const keys = [fromB64(secret.replace(/^whsec_/, '')), enc.encode(secret)].filter((k): k is Uint8Array => !!k && k.length > 0);
  const sent = header.split(' ').map((p) => p.split(',')[1]).filter(Boolean);
  for (const raw of keys) {
    const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = b64(await crypto.subtle.sign('HMAC', key, enc.encode(`${id}.${ts}.${body}`)));
    if (sent.includes(sig)) return true;
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const body = await req.text();
  const ok = await verify(SECRET, req.headers.get('webhook-id') ?? '', req.headers.get('webhook-timestamp') ?? '', body, req.headers.get('webhook-signature') ?? '');
  if (!ok) return new Response('invalid signature', { status: 403 });

  const event = JSON.parse(body) as { type?: string; data?: Record<string, any> };
  if (event.type !== 'order.paid' || !event.data) return new Response('ignored', { status: 202 });
  const o = event.data;
  const { data, error } = await service.rpc('record_supporter_order', {
    p_order_id: String(o.id),
    p_reference: o.metadata?.reference_id ?? null,
    p_email: o.customer?.email ?? null,
    p_product: o.product_id ?? o.product?.id ?? null,
    p_amount: typeof o.total_amount === 'number' ? o.total_amount : null,
    p_currency: o.currency ?? null,
  });
  // A failure answers 500, so Polar retries the delivery later.
  if (error) return new Response(`error: ${error.message}`, { status: 500 });
  return new Response(JSON.stringify({ ok: true, user: data ?? null }), { headers: { 'Content-Type': 'application/json' } });
});
