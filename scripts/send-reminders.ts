/**
 * Sends the daily "today's puzzle is ready" reminders (Phase 5, 2026-12). Run every hour: it picks the players whose
 * local time is the reminder hour (game_config reminder_hour, 11 AM) and who have not played today, then sends an
 * email (accounts with an email, through Resend) and a browser push notification (every saved subscription).
 * Each player gets at most one reminder per local day; turning the reminder off in the profile stops it.
 *
 * Usage: DATABASE_URL=postgres://... tsx scripts/send-reminders.ts [--dry-run] [--now 2026-12-04T06:00:00Z]
 * Env: RESEND_API_KEY, REMINDER_FROM (default "Kliminate <noreply@kliminate.com>"), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
 *      VAPID_SUBJECT (mailto: or https:), SITE_URL (default https://kliminate.com). Missing keys skip that channel.
 */
import pg from 'pg';
import webpush from 'web-push';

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

const TEXT: Record<string, { subject: string; body: string; button: string; off: string }> = {
  en: { subject: "Today's Kliminate puzzle is ready", body: "A new daily puzzle is waiting. Can you find the last country standing?", button: 'Play now', off: 'Turn reminders off in your profile' },
  fr: { subject: 'Le puzzle Kliminate du jour est prêt', body: 'Un nouveau puzzle vous attend. Trouverez-vous le dernier pays debout ?', button: 'Jouer', off: 'Désactiver les rappels dans votre profil' },
  pt: { subject: 'O quebra-cabeça Kliminate de hoje está pronto', body: 'Um novo desafio diário está esperando. Consegue encontrar o último país em pé?', button: 'Jogar agora', off: 'Desative os lembretes no seu perfil' },
  de: { subject: 'Das heutige Kliminate-Rätsel ist da', body: 'Ein neues Tagesrätsel wartet. Findest du das letzte verbleibende Land?', button: 'Jetzt spielen', off: 'Erinnerungen im Profil ausschalten' },
  es: { subject: 'El reto de Kliminate de hoy está listo', body: 'Te espera un nuevo reto diario. ¿Encontrarás el último país en pie?', button: 'Jugar ahora', off: 'Desactiva los recordatorios en tu perfil' },
  ar: { subject: 'لغز Kliminate اليومي جاهز', body: 'لغز يومي جديد بانتظارك. هل تجد آخر دولة صامدة؟', button: 'العب الآن', off: 'أوقف التذكيرات من ملفك الشخصي' },
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

async function sendEmail(to: string, lang: string) {
  const t = TEXT[lang] ?? TEXT.en;
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const html = `<div dir="${dir}" style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#1b2a3a">
<h1 style="font-size:22px;margin:0 0 12px">${esc(t.subject)}</h1><p style="font-size:16px;line-height:1.5">${esc(t.body)}</p>
<p style="margin:24px 0"><a href="${site}/?utm_source=reminder&utm_medium=email" style="background:#0f9b77;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:700">${esc(t.button)}</a></p>
<p style="font-size:12px;color:#6b7785"><a href="${site}/profile#reminders" style="color:#6b7785">${esc(t.off)}</a></p></div>`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: t.subject, html, text: `${t.body}\n\n${site}\n\n${t.off}: ${site}/profile#reminders`, headers: { 'List-Unsubscribe': `<${site}/profile#reminders>` } }),
  });
  if (!res.ok) throw new Error(`resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

const db = new pg.Client({ connectionString: url, ssl: url.includes('127.0.0.1') || url.includes('localhost') ? false : { rejectUnauthorized: false } });
await db.connect();
type Due = { user_id: string; email: string | null; language: string | null; local_date: string; push: { endpoint: string; p256dh: string; auth: string }[] };
let emails = 0;
let pushes = 0;
let failed = 0;
try {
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
    if (sent && !dry && !testEmail) await db.query('select public.mark_reminded_internal($1, $2)', [d.user_id, d.local_date]);
  }
  const on = (await db.query<{ n: number; p: number }>("select (select count(*)::int from public.profiles where remind_daily) n, (select count(*)::int from public.push_subscriptions) p")).rows[0];
  console.log(`::notice::${due.length} due this hour; sent ${emails} email(s), ${pushes} push notification(s), ${failed} failure(s). Reminders on: ${on?.n ?? '?'}, browser subscriptions: ${on?.p ?? '?'}`);
} finally {
  await db.end();
}
