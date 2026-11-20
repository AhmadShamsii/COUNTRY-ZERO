// Supabase Auth "Send Email" hook logic, shared by the auth-email Edge Function and the tests.
// Pure TypeScript using only Web Crypto (available in Deno and Node 20+).
//
// Supabase signs each hook call with Standard Webhooks (https://www.standardwebhooks.com):
//   headers webhook-id, webhook-timestamp, webhook-signature ("v1,<base64 HMAC-SHA256>" entries, space separated)
//   signed content: `${id}.${timestamp}.${rawBody}`, key: base64 part of the secret "v1,whsec_<base64>".
// This module does not create or change any token: it only builds the standard verify link from the
// token hash that Supabase Auth generated (GET /auth/v1/verify?token=<hash>&type=<type>&redirect_to=<url>).
import { renderAuthEmail, type AuthEmailKind } from './auth-email.ts';

export interface HookPayload {
  user: { email?: string; new_email?: string };
  email_data: {
    token?: string;
    token_hash?: string;
    redirect_to?: string;
    email_action_type: string;
    site_url?: string;
    token_new?: string;
    token_hash_new?: string;
  };
}

export interface PlannedEmail {
  to: string;
  kind: AuthEmailKind;
  subject: string;
  html: string;
  text: string;
}

const TOLERANCE_S = 5 * 60;

function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes: ArrayBuffer) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s);
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function signWebhook(secret: string, id: string, timestamp: string, body: string) {
  const key = await crypto.subtle.importKey('raw', b64ToBytes(secret.replace(/^v1,/, '').replace(/^whsec_/, '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `v1,${bytesToB64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`)))}`;
}

/** True only for a correctly signed, recent request. */
export async function verifyWebhook(secret: string, headers: { get(name: string): string | null }, body: string, nowS = Math.floor(Date.now() / 1000)) {
  const id = headers.get('webhook-id');
  const ts = headers.get('webhook-timestamp');
  const sigs = headers.get('webhook-signature');
  if (!secret || !id || !ts || !sigs || !/^\d+$/.test(ts)) return false;
  if (Math.abs(nowS - Number(ts)) > TOLERANCE_S) return false;
  const expected = await signWebhook(secret, id, ts, body);
  return sigs.split(' ').some((s) => safeEqual(s, expected));
}

/** The standard Supabase Auth verify link for a token hash. */
export function verifyUrl(supabaseUrl: string, tokenHash: string, type: string, redirectTo?: string) {
  const base = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/verify`;
  const q = new URLSearchParams({ token: tokenHash, type });
  if (redirectTo) q.set('redirect_to', redirectTo);
  return `${base}?${q.toString()}`;
}

const KIND: Record<string, AuthEmailKind> = {
  signup: 'signup',
  invite: 'invite',
  magiclink: 'magiclink',
  email: 'magiclink',
  recovery: 'recovery',
  email_change: 'email_change',
  reauthentication: 'reauthentication',
};

/**
 * Decides which emails to send for one hook call. Secure email change sends two:
 * Supabase names the hashes backwards for compatibility, so token_hash_new goes to the CURRENT
 * address and token_hash to the NEW address (documented in the Send Email Hook guide).
 */
export function planAuthEmails(p: HookPayload, supabaseUrl: string): PlannedEmail[] {
  const d = p.email_data;
  const kind = KIND[d.email_action_type];
  if (!kind) throw new Error(`unsupported_email_action:${d.email_action_type}`);
  const make = (to: string | undefined, hash: string | undefined, token: string | undefined): PlannedEmail[] => {
    if (!to) return [];
    if (kind === 'reauthentication') return [{ to, kind, ...renderAuthEmail(kind, { url: '', token: token ?? '' }) }];
    if (!hash) return [];
    return [{ to, kind, ...renderAuthEmail(kind, { url: verifyUrl(supabaseUrl, hash, d.email_action_type, d.redirect_to), token }) }];
  };
  if (kind === 'email_change') {
    if (d.token_hash_new && p.user.email && p.user.new_email) {
      return [...make(p.user.email, d.token_hash_new, d.token), ...make(p.user.new_email, d.token_hash, d.token_new)];
    }
    return make(p.user.new_email ?? p.user.email, d.token_hash, d.token);
  }
  return make(p.user.email, d.token_hash, d.token);
}
