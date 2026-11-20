import { describe, expect, it } from 'vitest';
import { renderAuthEmail, type AuthEmailKind } from '../../supabase/functions/_shared/auth-email';
import { planAuthEmails, signWebhook, verifyUrl, verifyWebhook } from '../../supabase/functions/_shared/auth-email-hook';
import { renderTemplates } from '../../scripts/build-email-templates';

const URL_ = 'https://abc.supabase.co/auth/v1/verify?token=hash123&type=signup&redirect_to=https%3A%2F%2Fcountryzero.example%2F';
const KINDS: AuthEmailKind[] = ['signup', 'recovery', 'magiclink', 'email_change', 'invite', 'reauthentication'];

describe('MAIL branded account emails', () => {
  it('MAIL-01 the confirmation email uses the requested copy and the real link in the button, the fallback and the text part', () => {
    const m = renderAuthEmail('signup', { url: URL_ });
    expect(m.subject).toBe('Confirm your Country Zero account');
    expect(m.html).toContain('Your next adventure starts here.');
    expect(m.html).toContain('One last step before you enter the game. Confirm your email address to activate your Country Zero account.');
    expect(m.html).toContain('CONFIRM MY EMAIL');
    expect(m.html).toContain("If the button doesn&#39;t work, copy and paste the confirmation link into your browser.");
    expect(m.html).toContain('Think you didn&#39;t create a Country Zero account? You can safely ignore this email.');
    const href = URL_.replace(/&/g, '&amp;');
    expect(m.html.split(`href="${href}"`).length - 1).toBe(3); // Outlook button, normal button, fallback link
    expect(m.text).toContain(URL_);
    expect(m.text).toContain('Your next adventure starts here.');
    expect(m.text).not.toMatch(/<[a-z]/i);
  });

  it('MAIL-02 every email is email-safe: inline styles, no images, scripts or external assets, mobile rules, no invented expiry', () => {
    for (const k of KINDS) {
      const { html } = renderAuthEmail(k, { url: URL_, token: '123456' });
      expect(html).not.toMatch(/<img|<script|<link|@import|url\(/i);
      expect(html.match(/(?:src|href)="https?:\/\/[^"]+"/g)?.every((a) => a.includes('abc.supabase.co')) ?? true).toBe(true);
      expect(html).toContain('max-width: 620px');
      expect(html).toContain('role="presentation"');
      expect(html).not.toMatch(/expire|hours?\b|minutes?\b/i);
    }
    const re = renderAuthEmail('reauthentication', { url: '', token: '482913' });
    expect(re.html).toContain('482913');
    expect(re.text).toContain('Your code: 482913');
  });

  it('MAIL-03 the dashboard templates keep the Supabase placeholders intact', () => {
    const t = renderTemplates();
    expect(t.map((x) => x.file).sort()).toEqual(['confirmation.html', 'email_change.html', 'invite.html', 'magic_link.html', 'reauthentication.html', 'recovery.html']);
    const conf = t.find((x) => x.file === 'confirmation.html')!.html;
    expect(conf).toContain('href="{{ .ConfirmationURL }}"');
    expect(t.find((x) => x.file === 'reauthentication.html')!.html).toContain('{{ .Token }}');
  });

  it('MAIL-04 the send-email hook accepts only correctly signed recent calls', async () => {
    const secret = 'v1,whsec_' + btoa('a-test-secret-of-some-length!!');
    const body = '{"x":1}';
    const now = 1_800_000_000;
    const sig = await signWebhook(secret, 'msg_1', String(now), body);
    const h = (o: Record<string, string>) => new Headers(o);
    expect(await verifyWebhook(secret, h({ 'webhook-id': 'msg_1', 'webhook-timestamp': String(now), 'webhook-signature': `v1,bogus ${sig}` }), body, now)).toBe(true);
    expect(await verifyWebhook(secret, h({ 'webhook-id': 'msg_1', 'webhook-timestamp': String(now), 'webhook-signature': sig }), '{"x":2}', now)).toBe(false);
    expect(await verifyWebhook(secret, h({ 'webhook-id': 'msg_1', 'webhook-timestamp': String(now), 'webhook-signature': sig }), body, now + 3600)).toBe(false);
    expect(await verifyWebhook(secret, h({ 'webhook-id': 'msg_1', 'webhook-timestamp': String(now) }), body, now)).toBe(false);
  });

  it('MAIL-05 the hook builds the standard verify link from Supabase’s token hash, and sends both emails for a secure email change', () => {
    expect(verifyUrl('https://abc.supabase.co/', 'h1', 'recovery', 'https://cz.example/reset?a=1')).toBe(
      'https://abc.supabase.co/auth/v1/verify?token=h1&type=recovery&redirect_to=https%3A%2F%2Fcz.example%2Freset%3Fa%3D1',
    );
    const [one] = planAuthEmails({ user: { email: 'p@example.com' }, email_data: { email_action_type: 'signup', token_hash: 'abc', token: '111', redirect_to: 'https://cz.example/' } }, 'https://abc.supabase.co');
    expect(one.to).toBe('p@example.com');
    expect(one.text).toContain('https://abc.supabase.co/auth/v1/verify?token=abc&type=signup&redirect_to=https%3A%2F%2Fcz.example%2F');
    const change = planAuthEmails(
      { user: { email: 'old@example.com', new_email: 'new@example.com' }, email_data: { email_action_type: 'email_change', token_hash: 'forNew', token_hash_new: 'forOld' } },
      'https://abc.supabase.co',
    );
    expect(change.map((c) => [c.to, c.text.includes('token=forOld')])).toEqual([
      ['old@example.com', true],
      ['new@example.com', false],
    ]);
    expect(change[1].text).toContain('token=forNew');
    expect(() => planAuthEmails({ user: { email: 'p@example.com' }, email_data: { email_action_type: 'weird' } }, 'https://x')).toThrow();
  });
});
