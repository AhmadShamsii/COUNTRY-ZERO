// Country Zero account emails (confirm sign-up, reset password, magic link, change email, invite, reauthenticate).
//
// One source for two uses:
//   * scripts/build-email-templates.ts renders these with Supabase's template placeholders
//     ({{ .ConfirmationURL }}, {{ .Token }}) into supabase/templates/*.html for the dashboard's Email Templates.
//   * The optional auth-email Edge Function (Supabase "Send Email" hook) renders them with the real
//     verification link and sends HTML plus a plain-text alternative.
// Email-safe: table layout, inline styles, no images or external assets, system fonts, a bulletproof button.
// Pure TypeScript (no Deno/Node APIs) so tests can render it.

export type AuthEmailKind = 'signup' | 'recovery' | 'magiclink' | 'email_change' | 'invite' | 'reauthentication';

export interface AuthEmailInput {
  /** The verification link produced by Supabase Auth (or the {{ .ConfirmationURL }} placeholder). */
  url: string;
  /** One-time code, shown only for reauthentication (or the {{ .Token }} placeholder). */
  token?: string;
}

interface Copy {
  subject: string;
  preheader: string;
  kicker: string;
  heading: string;
  body: string;
  cta: string;
  footer: string;
}

const COPY: Record<AuthEmailKind, Copy> = {
  signup: {
    subject: 'Confirm your Country Zero account',
    preheader: 'One last step before you enter the game.',
    kicker: 'Welcome, explorer',
    heading: 'Your next adventure starts here.',
    body: 'One last step before you enter the game. Confirm your email address to activate your Country Zero account.',
    cta: 'CONFIRM MY EMAIL',
    footer: "Think you didn't create a Country Zero account? You can safely ignore this email.",
  },
  recovery: {
    subject: 'Reset your Country Zero password',
    preheader: 'Choose a new password and get back to the map.',
    kicker: 'Password reset',
    heading: 'Lost your way? Let’s get you back.',
    body: 'Someone asked to reset the password for your Country Zero account. Use the button below to choose a new one.',
    cta: 'RESET MY PASSWORD',
    footer: "Didn't ask for this? You can safely ignore this email; your password stays the same.",
  },
  magiclink: {
    subject: 'Your Country Zero sign-in link',
    preheader: 'Tap the button to sign in. No password needed.',
    kicker: 'Sign in',
    heading: 'Back to the map in one tap.',
    body: 'Use the button below to sign in to Country Zero. The link works once.',
    cta: 'SIGN ME IN',
    footer: "Didn't try to sign in? You can safely ignore this email.",
  },
  email_change: {
    subject: 'Confirm your new Country Zero email',
    preheader: 'Confirm the new address for your account.',
    kicker: 'New email address',
    heading: 'New address, same explorer.',
    body: 'Confirm this email address to finish changing the address on your Country Zero account.',
    cta: 'CONFIRM NEW EMAIL',
    footer: "Didn't ask to change your email? Ignore this email and your address stays the same.",
  },
  invite: {
    subject: 'You are invited to Country Zero',
    preheader: 'Accept your invitation and start playing.',
    kicker: 'Invitation',
    heading: 'Your next adventure starts here.',
    body: 'You have been invited to create a Country Zero account. Accept the invitation to set it up.',
    cta: 'ACCEPT INVITATION',
    footer: "Not expecting this? You can safely ignore this email.",
  },
  reauthentication: {
    subject: 'Your Country Zero confirmation code',
    preheader: 'Enter this code to confirm it is you.',
    kicker: 'Confirm it’s you',
    heading: 'Here is your code.',
    body: 'Enter this code in Country Zero to confirm the change to your account.',
    cta: '',
    footer: "Didn't request a code? You can safely ignore this email.",
  },
};

const C = {
  bg: '#f5ecd9',
  panel: '#fffaf0',
  ink: '#14283b',
  muted: '#566779',
  primary: '#0e9a78',
  primaryDark: '#0a7a5f',
  navy: '#0c1726',
  orange: '#ff6a3d',
  gold: '#e6a417',
  line: '#e7dcc6',
};
const FALLBACK = "If the button doesn't work, copy and paste the confirmation link into your browser.";
const DISPLAY = "'Arial Black', 'Helvetica Neue', Arial, sans-serif";
const TEXT = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function authEmailSubject(kind: AuthEmailKind) {
  return COPY[kind].subject;
}

export function renderAuthEmail(kind: AuthEmailKind, input: AuthEmailInput): { subject: string; html: string; text: string } {
  const c = COPY[kind];
  const url = esc(input.url);
  const code = input.token ? esc(input.token) : '';
  const button = c.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:28px auto 8px">
  <tr><td align="center" bgcolor="${C.primary}" style="border-radius:14px;border-bottom:4px solid ${C.primaryDark}">
    <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${url}" style="height:52px;v-text-anchor:middle;width:280px" arcsize="25%" fillcolor="${C.primary}" stroke="f"><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold">${esc(c.cta)}</center></v:roundrect><![endif]-->
    <!--[if !mso]><!-- --><a href="${url}" target="_blank" class="cz-btn" style="display:inline-block;padding:16px 34px;font-family:${DISPLAY};font-size:16px;font-weight:900;letter-spacing:1.5px;color:#ffffff;text-decoration:none;border-radius:14px">${esc(c.cta)}</a><!--<![endif]-->
  </td></tr>
</table>`
    : `<p style="margin:28px 0 8px;text-align:center"><span style="display:inline-block;padding:14px 26px;background:${C.navy};color:#ffffff;border-radius:14px;font-family:${DISPLAY};font-size:30px;letter-spacing:8px">${code}</span></p>`;
  const fallback = c.cta
    ? `<p style="margin:22px 0 6px;font-size:13px;line-height:1.5;color:${C.muted}">${esc(FALLBACK)}</p>
<p style="margin:0;font-size:12px;line-height:1.5;word-break:break-all"><a href="${url}" target="_blank" style="color:${C.primary};text-decoration:underline">${url}</a></p>`
    : '';

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(c.subject)}</title>
<style>
  body { margin:0; padding:0; background:${C.bg}; }
  a.cz-btn:hover { background:${C.primaryDark} !important; }
  @media (max-width: 620px) {
    .cz-card { width:100% !important; border-radius:0 !important; }
    .cz-pad { padding-left:22px !important; padding-right:22px !important; }
    .cz-h1 { font-size:26px !important; line-height:32px !important; }
    a.cz-btn { display:block !important; padding:16px 18px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg}">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" class="cz-card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:${C.panel};border-radius:24px;overflow:hidden;border:1px solid ${C.line}">
    <tr><td bgcolor="${C.navy}" style="background:${C.navy};padding:26px 32px 22px" class="cz-pad">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td width="44" height="44" align="center" valign="middle" bgcolor="${C.navy}" style="width:44px;height:44px;border-radius:22px;border:3px solid #e8d9b5;font-family:${DISPLAY};font-size:24px;font-weight:900;color:${C.orange};line-height:40px">Z</td>
        <td style="padding-left:12px;font-family:${DISPLAY};font-size:22px;font-weight:900;letter-spacing:1px;color:#f4ecda">COUNTRY<span style="color:#2fd1a6">ZERO</span></td>
      </tr></table>
      <p style="margin:18px 0 0;font-family:${TEXT};font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${C.gold}">${esc(c.kicker)}</p>
    </td></tr>
    <tr><td height="6" bgcolor="${C.orange}" style="height:6px;line-height:6px;font-size:0;background:${C.orange}">&nbsp;</td></tr>
    <tr><td class="cz-pad" style="padding:34px 40px 30px;font-family:${TEXT};color:${C.ink}">
      <h1 class="cz-h1" style="margin:0 0 14px;font-family:${DISPLAY};font-size:30px;line-height:36px;font-weight:900;color:${C.ink}">${esc(c.heading)}</h1>
      <p style="margin:0;font-size:16px;line-height:1.6;color:${C.ink}">${esc(c.body)}</p>
      ${button}
      ${fallback}
    </td></tr>
    <tr><td class="cz-pad" style="padding:20px 40px 28px;border-top:1px solid ${C.line};font-family:${TEXT};font-size:13px;line-height:1.5;color:${C.muted}">
      <p style="margin:0">${esc(c.footer)}</p>
      <p style="margin:10px 0 0;font-size:12px">Country Zero · the geography elimination game</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>
`;

  const text = [
    'COUNTRY ZERO',
    '',
    c.heading,
    '',
    c.body,
    '',
    ...(c.cta ? [`${c.cta.charAt(0)}${c.cta.slice(1).toLowerCase()}:`, input.url] : [`Your code: ${input.token ?? ''}`]),
    '',
    ...(c.cta ? [FALLBACK, ''] : []),
    c.footer,
  ].join('\n');

  return { subject: c.subject, html, text };
}
