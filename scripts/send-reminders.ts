/**
 * Sends the daily "today's puzzle is ready" reminders (Phase 5, 2026-12). Run every hour: it picks the players whose
 * local time is the reminder hour (game_config reminder_hour, 11 AM) and who have not played today, then sends an
 * email (accounts with an email, through Resend) and a browser push notification (every saved subscription).
 * Each player gets at most one reminder per local day; turning the reminder off in the profile stops it.
 * Since 2026-12-08 the main sender is the send-reminders Edge Function, called on time by pg_cron (GitHub drops most
 * hourly scheduled runs). This script is the backup, and on every run it copies the sender keys into Supabase Vault
 * for the Edge Function. Both claim a reminder atomically before sending, so nobody gets two.
 *
 * Usage: DATABASE_URL=postgres://... tsx scripts/send-reminders.ts [--dry-run] [--now 2026-12-04T06:00:00Z]
 * Env: RESEND_API_KEY, REMINDER_FROM (default "Kliminate <noreply@kliminate.com>"), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
 *      VAPID_SUBJECT (mailto: or https:), SITE_URL (default https://kliminate.com). Missing keys skip that channel.
 */
import pg from 'pg';
import webpush from 'web-push';
import { TEXT, sendEmail as sendEmailWith } from '../supabase/functions/_shared/reminder-text.ts';

const argv = process.argv.slice(2);
const dry = argv.includes('--dry-run');
// --test <account email>: send one reminder to that account right now, whatever the time or played state, and
// don't count it as today's reminder (Ahmad 2026-12-04, to check email and browser notifications end to end).
const testEmail = argv.includes('--test') ? (argv[argv.indexOf('--test') + 1] ?? '').trim().toLowerCase() : '';
const now = argv.includes('--now') ? new Date(argv[argv.indexOf('--now') + 1]) : new Date();
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');
const site = (process.env.SITE_URL || 'https://kliminate.com').replace(/\/$/, '');
const resendKey = process.env.RESEND_API_KEY;
const from = process.env.REMINDER_FROM || 'Kliminate <noreply@kliminate.com>';
const vapid = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY;
if (vapid) webpush.setVapidDetails(process.env.VAPID_SUBJECT || site, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);

const sendEmail = (to: string, lang: string) => sendEmailWith(to, lang, site, from, resendKey!);

const db = new pg.Client({ connectionString: url, ssl: url.includes('127.0.0.1') || url.includes('localhost') ? false : { rejectUnauthorized: false } });
await db.connect();
type Due = { user_id: string; email: string | null; language: string | null; local_date: string; push: { endpoint: string; p256dh: string; auth: string }[] };
let emails = 0;
let pushes = 0;
let failed = 0;
try {
  // Keys for the Edge Function (migration 084). Values never leave the database connection.
  if (!dry && !testEmail) {
    const keys: Record<string, string | undefined> = {
      reminder_vapid_public: process.env.VAPID_PUBLIC_KEY,
      reminder_vapid_private: process.env.VAPID_PRIVATE_KEY,
      reminder_vapid_subject: process.env.VAPID_SUBJECT || site,
      reminder_resend_key: resendKey,
      reminder_from: from,
      reminder_function_url: process.env.REMINDER_FUNCTION_URL,
    };
    try {
      for (const [k, v] of Object.entries(keys)) if (v) await db.query('select public.set_reminder_key_internal($1, $2)', [k, v]);
    } catch (e) {
      console.log(`::warning::could not copy reminder keys to Vault: ${(e as Error).message.slice(0, 200)}`);
    }
  }
  const due = testEmail
    ? (
        await db.query<Due>(
          `select u.id user_id, u.email, p.language, current_date::text local_date,
             coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)) from public.push_subscriptions s where s.user_id = u.id), '[]') push
           from auth.users u left join public.profiles p on p.user_id = u.id where lower(u.email) = $1`,
          [testEmail],
        )
      ).rows
    : (await db.query<Due>('select user_id, email, language, local_date::text, push from public.reminders_due_internal($1)', [now.toISOString()])).rows;
  if (testEmail) console.log(due.length ? `::notice::Test reminder for one account: ${due[0].push.length} browser subscription(s)` : '::warning::Test: no account has that email');
  console.log(`${due.length} player(s) due at ${now.toISOString()}${dry ? ' (dry run)' : ''}`);
  // Annotations show on the run page without opening the log (Ahmad 2026-12-04: reminders were not arriving).
  if (!resendKey) console.log('::warning::RESEND_API_KEY secret is missing: no reminder emails are sent');
  if (!vapid) console.log('::warning::VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY secrets are missing: no browser notifications are sent');
  for (const d of due) {
    const lang = (d.language ?? 'en').slice(0, 2);
    const t = TEXT[lang] ?? TEXT.en;
    // Take the reminder first so the Edge Function cannot send it too; give it back if nothing was sent.
    if (!dry && !testEmail && !(await db.query<{ ok: boolean }>('select public.claim_reminder_internal($1, $2) ok', [d.user_id, d.local_date])).rows[0]?.ok) continue;
    let sent = false;
    if (d.email && resendKey) {
      if (dry) sent = true;
      else
        try {
          await sendEmail(d.email, lang);
          sent = true;
          emails++;
        } catch (e) {
          failed++;
          console.log(`email failed for ${d.user_id}: ${(e as Error).message}`);
        }
    }
    if (vapid) {
      for (const s of d.push) {
        if (dry) {
          sent = true;
          continue;
        }
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: t.subject, body: t.body, url: `${site}/?utm_source=reminder&utm_medium=push` }), { TTL: 6 * 3600 });
          sent = true;
          pushes++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          // 404/410: the browser dropped the subscription; forget it.
          if (code === 404 || code === 410) await db.query('select public.drop_push_subscription_internal($1)', [s.endpoint]);
          else {
            failed++;
            console.log(`push failed for ${d.user_id}: ${code ?? (e as Error).message}`);
          }
        }
      }
    }
    if (!sent && !dry && !testEmail) await db.query('select public.unclaim_reminder_internal($1, $2)', [d.user_id, d.local_date]);
  }
  const on = (await db.query<{ n: number; p: number }>("select (select count(*)::int from public.profiles where remind_daily) n, (select count(*)::int from public.push_subscriptions) p")).rows[0];
  console.log(`::notice::${due.length} due this hour; sent ${emails} email(s), ${pushes} push notification(s), ${failed} failure(s). Reminders on: ${on?.n ?? '?'}, browser subscriptions: ${on?.p ?? '?'}`);
} finally {
  await db.end();
}
