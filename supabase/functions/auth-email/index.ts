// Supabase Edge Function: the Auth "Send Email" hook. Sends Country Zero's branded account emails
// (HTML plus a plain-text alternative) through Resend, using the verify link built from the token hash
// that Supabase Auth generated. Token creation and verification stay entirely inside Supabase Auth.
//
// Optional. Without this hook, the same branded HTML can be pasted into Authentication > Email Templates
// (see supabase/templates/ and docs/EMAIL.md); the hook is only needed for the plain-text part.
//
// Secrets: SEND_EMAIL_HOOK_SECRET (shown when the hook is created, "v1,whsec_..."), RESEND_API_KEY,
// AUTH_FROM_EMAIL (e.g. "Country Zero <account@your-domain>", needs a verified Resend domain).
// SUPABASE_URL is provided by Supabase.
//
// Deploy: supabase functions deploy auth-email --no-verify-jwt
// Then: Authentication > Hooks > Send Email > HTTPS, URL https://<ref>.supabase.co/functions/v1/auth-email
import { planAuthEmails, verifyWebhook, type HookPayload } from '../_shared/auth-email-hook.ts';

const secret = Deno.env.get('SEND_EMAIL_HOOK_SECRET') ?? '';
const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
const from = Deno.env.get('AUTH_FROM_EMAIL') ?? '';
const supabaseUrl = Deno.env.get('SUPABASE_URL')!;

// Supabase Auth expects 200 with an empty object on success, or { error: { http_code, message } }.
const fail = (http_code: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code, message } }), { status: http_code, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return fail(405, 'method_not_allowed');
  const raw = await req.text();
  if (!(await verifyWebhook(secret, req.headers, raw))) return fail(401, 'invalid_signature');
  if (!apiKey || !from) return fail(500, 'email_not_configured');
  let emails;
  try {
    emails = planAuthEmails(JSON.parse(raw) as HookPayload, supabaseUrl);
  } catch (e) {
    return fail(400, e instanceof Error ? e.message : 'bad_payload');
  }
  for (const m of emails) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10_000);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `auth-${req.headers.get('webhook-id')}-${m.to}` },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
      });
      if (!res.ok) {
        console.error('auth-email send failed', res.status, m.kind);
        return fail(502, `provider_${res.status}`);
      }
    } catch {
      return fail(502, 'provider_unreachable');
    } finally {
      clearTimeout(timer);
    }
  }
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
});
