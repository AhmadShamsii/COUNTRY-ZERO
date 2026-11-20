/**
 * Branded account emails against the real local Supabase Auth server (GoTrue):
 * Auth generates the token, the email carries the standard verify link built from it,
 * following that link signs the player in, and a tampered link is refused.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { randomUUID } from './helpers';
import { planAuthEmails } from '../functions/_shared/auth-email-hook';

const env = Object.fromEntries(
  readFileSync(join(import.meta.dirname, '..', '..', '.local', 'stack.env'), 'utf8')
    .split('\n')
    .filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const AUTH = 'http://127.0.0.1:54321';
const KEY = env.SERVICE_ROLE_KEY;
const REDIRECT = 'http://127.0.0.1:4173/'; // in the local Auth redirect allow list

async function generate(type: 'signup' | 'recovery' | 'magiclink', email: string) {
  const res = await fetch(`${AUTH}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, email, password: type === 'signup' ? `pw-${randomUUID()}` : undefined, redirect_to: REDIRECT }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { email: string; hashed_token: string; email_otp: string; verification_type: string };
}
const linkIn = (text: string) => text.match(/https?:\/\/\S+\/auth\/v1\/verify\?\S+/)![0];

describe('DB-MAIL branded emails with real Supabase Auth links', () => {
  for (const type of ['signup', 'recovery', 'magiclink'] as const) {
    it(`DB-MAIL-${type} the emailed link verifies, and a tampered one is refused`, async () => {
      const email = `mail-${type}-${randomUUID()}@example.com`;
      if (type !== 'signup') await generate('signup', email);
      const g = await generate(type, email);
      const [mail] = planAuthEmails({ user: { email }, email_data: { email_action_type: type, token_hash: g.hashed_token, token: g.email_otp, redirect_to: REDIRECT } }, AUTH);
      expect(mail.to).toBe(email);
      const link = linkIn(mail.text);
      expect(mail.html).toContain(`href="${link.replace(/&/g, '&amp;')}"`);
      const ok = await fetch(link, { redirect: 'manual' });
      expect(ok.status).toBe(303);
      const loc = ok.headers.get('location')!;
      expect(loc.startsWith(REDIRECT)).toBe(true);
      expect(loc).toContain('access_token=');
      // Single use: the same link does not work twice.
      expect((await fetch(link, { redirect: 'manual' })).headers.get('location')).not.toContain('access_token=');
      const bad = await fetch(link.replace(/token=[^&]+/, 'token=' + 'f'.repeat(g.hashed_token.length)), { redirect: 'manual' });
      expect(bad.headers.get('location') ?? '').not.toContain('access_token=');
    });
  }
});
