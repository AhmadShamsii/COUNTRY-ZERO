# Email: account emails and feedback delivery

Country Zero sends two kinds of email. Both are sent by the server only; the browser never talks to an email provider
and never sees a provider key or the feedback inbox address.

| Email | Sent by | Needs |
|---|---|---|
| Account emails (confirm sign-up, reset password, magic link, change email, invite, confirmation code) | Supabase Auth | A custom SMTP server, or the optional `auth-email` hook |
| Feedback and contact messages to the admin inbox | `send-feedback` Edge Function | Resend API key and the inbox address as secrets |

## Why confirmation emails do not arrive today

Supabase's built-in email service only delivers to members of the Supabase project's team, and only a few per hour.
Players outside the team never get the confirmation email. Fix: set a custom SMTP server in
**Authentication > Emails > SMTP Settings** (for example Resend's SMTP: host `smtp.resend.com`, port 465, user `resend`,
password = the Resend API key, sender on a domain verified in Resend).

## Branded account emails

The design and copy live in `supabase/functions/_shared/auth-email.ts`. There are two ways to use them.

### Option A: dashboard templates (simplest)

1. `pnpm emails:build` writes `supabase/templates/*.html` (already committed).
2. In **Authentication > Emails > Templates**, for each template paste the subject and the HTML body from the file
   listed in `supabase/templates/README.md` (Confirm signup = `confirmation.html`, Reset password = `recovery.html`,
   Magic link = `magic_link.html`, Change email address = `email_change.html`, Invite user = `invite.html`,
   Reauthentication = `reauthentication.html`).

The templates use Supabase's own `{{ .ConfirmationURL }}` and `{{ .Token }}`, so token creation and verification are
unchanged. Supabase sends dashboard templates as HTML only: there is no separate plain-text part with this option.

### Option B: the `auth-email` Send Email hook (HTML plus plain text)

1. `supabase functions deploy auth-email --no-verify-jwt`
2. **Authentication > Hooks > Send Email**: type HTTPS, URL `https://<ref>.supabase.co/functions/v1/auth-email`.
   Copy the secret it shows.
3. `supabase secrets set SEND_EMAIL_HOOK_SECRET='v1,whsec_...' RESEND_API_KEY=... AUTH_FROM_EMAIL='Country Zero <account@your-domain>'`

The hook checks Supabase's signature, builds the standard link
`https://<ref>.supabase.co/auth/v1/verify?token=<token_hash>&type=<type>&redirect_to=<url>` from the token Supabase Auth
generated, and sends HTML plus plain text through Resend. With the hook enabled, SMTP settings and dashboard templates
are not used. If the hook fails, Supabase reports the error to the player's sign-up request; it does not fall back.

The emails do not state an expiry time, because the link lifetime is a project setting
(**Authentication > Emails > Email OTP Expiration**) that the email cannot read reliably.

## Feedback delivery

1. `supabase functions deploy send-feedback`
2. `supabase secrets set RESEND_API_KEY=... FEEDBACK_RECIPIENT_EMAIL=<admin inbox> FEEDBACK_FROM_EMAIL='Country Zero <feedback@your-domain>'`
   - Without a verified domain, Resend only allows sending to the address that owns the Resend account,
     from `onboarding@resend.dev` (the default sender). Sign up for Resend with the admin inbox address to use this.
3. Optional: `FEEDBACK_CRON_SECRET=<random>` and a schedule that POSTs `{"action":"process"}` with header
   `x-cron-secret` to retry waiting messages. Admins can also press **Send waiting emails** in Admin > Feedback.

Every message is stored before any sending is attempted, so nothing is lost if email is not set up yet; it waits
as "Email not set up" and is sent once the secrets exist.
