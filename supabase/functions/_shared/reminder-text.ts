// Daily reminder texts and email body, shared by the send-reminders Edge Function and scripts/send-reminders.ts.
export const TEXT: Record<string, { subject: string; body: string; button: string; off: string }> = {
  en: { subject: "Today's Kliminate puzzle is ready", body: "A new daily puzzle is waiting. Can you find the last country standing?", button: 'Play now', off: 'Turn reminders off in your profile' },
  fr: { subject: 'Le puzzle Kliminate du jour est prêt', body: 'Un nouveau puzzle vous attend. Trouverez-vous le dernier pays debout ?', button: 'Jouer', off: 'Désactiver les rappels dans votre profil' },
  pt: { subject: 'O quebra-cabeça Kliminate de hoje está pronto', body: 'Um novo desafio diário está esperando. Consegue encontrar o último país em pé?', button: 'Jogar agora', off: 'Desative os lembretes no seu perfil' },
  de: { subject: 'Das heutige Kliminate-Rätsel ist da', body: 'Ein neues Tagesrätsel wartet. Findest du das letzte verbleibende Land?', button: 'Jetzt spielen', off: 'Erinnerungen im Profil ausschalten' },
  es: { subject: 'El reto de Kliminate de hoy está listo', body: 'Te espera un nuevo reto diario. ¿Encontrarás el último país en pie?', button: 'Jugar ahora', off: 'Desactiva los recordatorios en tu perfil' },
  ar: { subject: 'لغز Kliminate اليومي جاهز', body: 'لغز يومي جديد بانتظارك. هل تجد آخر دولة صامدة؟', button: 'العب الآن', off: 'أوقف التذكيرات من ملفك الشخصي' },
};

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function sendEmail(to: string, lang: string, site: string, from: string, resendKey: string) {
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

