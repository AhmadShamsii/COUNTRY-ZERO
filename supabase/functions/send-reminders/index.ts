// Sends the daily "today's puzzle is ready" reminders (email + browser push). Called every hour by pg_cron
// (public.trigger_reminders_internal, migration 084) with the x-cron-secret header; GitHub's hourly schedule was
// dropping most runs, so reminders were never sent at 11 AM (Ahmad 2026-12-08).
// Keys come from Supabase Vault (reminder_* names), copied there by the GitHub Reminders workflow.
// Deploy with JWT verification OFF (MCP deploy verify_jwt=false, or `supabase functions deploy send-reminders
// --no-verify-jwt`; this repo has no supabase/config.toml): the cron secret is the authentication. Body {"dry": true} lists who is due without sending.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { TEXT, sendEmail } from '../_shared/reminder-text.ts';
import { sendWinback, type WinbackData } from '../_shared/winback-email.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const site = 'https://kliminate.com';
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

type Alert = { id: number; language: string | null; data: { name?: string; score?: number; your_score?: number; puzzle_no?: number | null; your_attempt?: string }; push: { endpoint: string; p256dh: string; auth: string }[] };

const ALERT: Record<string, { title: string; body: string }> = {
  en: { title: '{name} beat your score!', body: 'Kliminate{no}: {score} vs your {mine}. Rematch?' },
  es: { title: '¡{name} superó tu puntuación!', body: 'Kliminate{no}: {score} contra tus {mine}. ¿Revancha?' },
  fr: { title: '{name} a battu ton score !', body: 'Kliminate{no} : {score} contre tes {mine}. Revanche ?' },
  de: { title: '{name} hat deine Punktzahl geschlagen!', body: 'Kliminate{no}: {score} gegen deine {mine}. Revanche?' },
  pt: { title: '{name} superou sua pontuação!', body: 'Kliminate{no}: {score} contra seus {mine}. Revanche?' },
  ar: { title: '{name} تفوّق على نتيجتك!', body: 'Kliminate{no}: {score} مقابل {mine}. هل تريد ردّ الاعتبار؟' },
};
function alertText(a: Alert) {
  const t = ALERT[(a.language ?? 'en').slice(0, 2)] ?? ALERT.en;
  const fill = (s: string) =>
    s.replace('{name}', a.data.name ?? 'A friend').replace('{no}', a.data.puzzle_no ? ` #${a.data.puzzle_no}` : '')
      .replace('{score}', String(a.data.score ?? 0)).replace('{mine}', String(a.data.your_score ?? 0));
  return { title: fill(t.title), body: fill(t.body), tag: 'friend-alert', url: `${site}${a.data.your_attempt ? `/results/${a.data.your_attempt}` : '/'}?utm_source=alert&utm_medium=push` };
}

type Due = { user_id: string; email: string | null; language: string | null; local_date: string; push: { endpoint: string; p256dh: string; auth: string }[] };

Deno.serve(async (req) => {
  const { data: keys, error: kErr } = await db.rpc('reminder_keys_internal');
  if (kErr || !keys) return json({ error: 'keys_unavailable' }, 503);
  const k = keys as Record<string, string>;
  if (!k.reminder_cron_secret || req.headers.get('x-cron-secret') !== k.reminder_cron_secret) return json({ error: 'forbidden' }, 403);
  let body: { dry?: boolean; alerts?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    /* empty body */
  }
  const dry = body.dry === true;
  const vapid = !!(k.reminder_vapid_public && k.reminder_vapid_private);
  if (vapid) webpush.setVapidDetails(k.reminder_vapid_subject || site, k.reminder_vapid_public, k.reminder_vapid_private);
  const resend = k.reminder_resend_key;
  const from = k.reminder_from || 'Kliminate <noreply@kliminate.com>';

  // {"alerts": true}: send pending "a friend beat your score" phone alerts (migration 093), nothing else.
  if (body.alerts === true) {
    if (!vapid) return json({ alerts: 0, push_key: false });
    const { data: due, error: aErr } = await db.rpc('alerts_due_internal');
    if (aErr) return json({ error: 'alerts_failed', detail: aErr.message }, 500);
    let sent = 0;
    for (const a of (due ?? []) as Alert[]) {
      const msg = alertText(a);
      for (const s of a.push)
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 12 * 3600 });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.rpc('drop_push_subscription_internal', { p_endpoint: s.endpoint });
        }
    }
    return json({ alerts: (due ?? []).length, sent });
  }

  const { data, error } = await db.rpc('reminders_due_internal', { p_now: new Date().toISOString() });
  if (error) return json({ error: 'due_failed', detail: error.message }, 500);
  const due = (data ?? []) as Due[];
  let emails = 0;
  let pushes = 0;
  let failed = 0;
  let skipped = 0;
  const errors: string[] = [];
  for (const d of due) {
    if (dry) continue;
    const { data: ok } = await db.rpc('claim_reminder_internal', { p_user: d.user_id, p_date: d.local_date });
    if (ok !== true) {
      skipped++;
      continue;
    }
    const lang = (d.language ?? 'en').slice(0, 2);
    const t = TEXT[lang] ?? TEXT.en;
    let sent = false;
    if (d.email && resend)
      try {
        await sendEmail(d.email, lang, site, from, resend);
        sent = true;
        emails++;
      } catch (e) {
        failed++;
        errors.push(`email: ${(e as Error).message.slice(0, 120)}`);
      }
    if (vapid)
      for (const s of d.push)
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: t.subject, body: t.body, url: `${site}/?utm_source=reminder&utm_medium=push` }), { TTL: 6 * 3600 });
          sent = true;
          pushes++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          // 404/410: the browser dropped the subscription; forget it.
          if (code === 404 || code === 410) await db.rpc('drop_push_subscription_internal', { p_endpoint: s.endpoint });
          else {
            failed++;
            errors.push(`push: ${code ?? (e as Error).message.slice(0, 120)}`);
          }
        }
    if (!sent) await db.rpc('unclaim_reminder_internal', { p_user: d.user_id, p_date: d.local_date });
  }
  // Win-back emails (migration 097): one email to signed-in players who skipped 3 days of the daily puzzle.
  let winback = 0;
  let winbackSent = 0;
  const { data: wb, error: wErr } = await db.rpc('winback_due_internal', { p_now: new Date().toISOString() });
  if (wErr) errors.push(`winback: ${wErr.message.slice(0, 120)}`);
  for (const w of (wb ?? []) as (WinbackData & { email: string })[]) {
    winback++;
    if (dry || !resend) continue;
    const { data: ok } = await db.rpc('claim_winback_internal', { p_user: w.user_id });
    if (ok !== true) continue;
    try {
      await sendWinback(w.email, w, site, from, resend);
      winbackSent++;
    } catch (e) {
      failed++;
      errors.push(`winback: ${(e as Error).message.slice(0, 120)}`);
      await db.rpc('unclaim_winback_internal', { p_user: w.user_id });
    }
  }
  const res = { due: due.length, dry, emails, pushes, winback, winback_sent: winbackSent, failed, skipped, email_key: !!resend, push_key: vapid, errors: errors.slice(0, 5) };
  console.log(JSON.stringify(res));
  return json(res);
});
