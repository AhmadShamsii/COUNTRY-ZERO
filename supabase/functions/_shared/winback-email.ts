// Win-back email (migration 097): one email to a signed-in player who skipped 3 days of the daily puzzle.
// Same look as the Supabase auth emails (project files email-templates/). Used by send-reminders and by
// scripts/winback-preview.ts (renders the HTML for a screenshot).
import { esc } from "./reminder-text.ts";

type T = {
  subject: string;
  preheader: string;
  kicker: string;
  title: string;
  body: string;
  today: string;
  days: string;
  button: string;
  why: string;
  off: string;
  regions: Record<string, string>;
  world: string;
  mystery: string;
};
export const WINBACK: Record<string, T> = {
  en: {
    subject: "Your streak is waiting",
    preheader: "Today's puzzle is {region}. Start a new streak in 2 minutes.",
    kicker: "We saved your spot",
    title: "Your streak is waiting.",
    body: "You haven't played Kliminate for a few days. Today's puzzle is ready, and a new streak starts with one game.",
    today: "Today's region",
    days: "You have played {n} daily puzzles so far.",
    button: "PLAY TODAY’S PUZZLE",
    why: "You get this email once because you stopped playing for a few days.",
    off: "Unsubscribe from these emails",
    regions: {
      europe: "Europe",
      africa: "Africa",
      asia: "Asia",
      americas_oceania: "Americas & Oceania",
    },
    world: "The whole World",
    mystery: "Mystery continent",
  },
  fr: {
    subject: "Votre série vous attend",
    preheader:
      "Le puzzle du jour : {region}. Lancez une nouvelle série en 2 minutes.",
    kicker: "Votre place est gardée",
    title: "Votre série vous attend.",
    body: "Vous n'avez pas joué à Kliminate depuis quelques jours. Le puzzle du jour est prêt, et une nouvelle série commence avec une partie.",
    today: "Région du jour",
    days: "Vous avez déjà joué {n} puzzles quotidiens.",
    button: "JOUER LE PUZZLE DU JOUR",
    why: "Vous recevez cet e-mail une seule fois parce que vous n'avez pas joué depuis quelques jours.",
    off: "Se désabonner de ces e-mails",
    regions: {
      europe: "Europe",
      africa: "Afrique",
      asia: "Asie",
      americas_oceania: "Amériques et Océanie",
    },
    world: "Le monde entier",
    mystery: "Continent mystère",
  },
  pt: {
    subject: "Sua sequência está esperando",
    preheader:
      "O desafio de hoje é {region}. Comece uma nova sequência em 2 minutos.",
    kicker: "Guardamos seu lugar",
    title: "Sua sequência está esperando.",
    body: "Você não joga Kliminate há alguns dias. O desafio de hoje está pronto, e uma nova sequência começa com um jogo.",
    today: "Região de hoje",
    days: "Você já jogou {n} desafios diários.",
    button: "JOGAR O DESAFIO DE HOJE",
    why: "Você recebe este e-mail uma vez porque parou de jogar por alguns dias.",
    off: "Cancelar estes e-mails",
    regions: {
      europe: "Europa",
      africa: "África",
      asia: "Ásia",
      americas_oceania: "Américas e Oceania",
    },
    world: "O mundo inteiro",
    mystery: "Continente mistério",
  },
  de: {
    subject: "Deine Serie wartet",
    preheader: "Heute: {region}. Starte in 2 Minuten eine neue Serie.",
    kicker: "Dein Platz ist frei",
    title: "Deine Serie wartet.",
    body: "Du hast Kliminate ein paar Tage nicht gespielt. Das heutige Rätsel ist bereit, und eine neue Serie beginnt mit einem Spiel.",
    today: "Region von heute",
    days: "Du hast schon {n} Tagesrätsel gespielt.",
    button: "HEUTIGES RÄTSEL SPIELEN",
    why: "Du bekommst diese E-Mail einmal, weil du ein paar Tage nicht gespielt hast.",
    off: "Diese E-Mails abbestellen",
    regions: {
      europe: "Europa",
      africa: "Afrika",
      asia: "Asien",
      americas_oceania: "Amerika & Ozeanien",
    },
    world: "Die ganze Welt",
    mystery: "Mystery-Kontinent",
  },
  es: {
    subject: "Tu racha te espera",
    preheader:
      "El reto de hoy es {region}. Empieza una nueva racha en 2 minutos.",
    kicker: "Te guardamos el sitio",
    title: "Tu racha te espera.",
    body: "Hace unos días que no juegas a Kliminate. El reto de hoy está listo, y una nueva racha empieza con una partida.",
    today: "Región de hoy",
    days: "Ya has jugado {n} retos diarios.",
    button: "JUGAR EL RETO DE HOY",
    why: "Recibes este correo una sola vez porque dejaste de jugar unos días.",
    off: "Darse de baja de estos correos",
    regions: {
      europe: "Europa",
      africa: "África",
      asia: "Asia",
      americas_oceania: "América y Oceanía",
    },
    world: "El mundo entero",
    mystery: "Continente misterioso",
  },
  ar: {
    subject: "سلسلتك بانتظارك",
    preheader: "لغز اليوم: {region}. ابدأ سلسلة جديدة في دقيقتين.",
    kicker: "مكانك محفوظ",
    title: "سلسلتك بانتظارك.",
    body: "لم تلعب Kliminate منذ بضعة أيام. لغز اليوم جاهز، والسلسلة الجديدة تبدأ بلعبة واحدة.",
    today: "منطقة اليوم",
    days: "لعبت {n} ألغاز يومية حتى الآن.",
    button: "العب لغز اليوم",
    why: "تصلك هذه الرسالة مرة واحدة لأنك توقفت عن اللعب لبضعة أيام.",
    off: "إلغاء الاشتراك في هذه الرسائل",
    regions: {
      europe: "أوروبا",
      africa: "أفريقيا",
      asia: "آسيا",
      americas_oceania: "الأمريكتان وأوقيانوسيا",
    },
    world: "العالم كله",
    mystery: "قارة غامضة",
  },
};

export type WinbackData = {
  user_id: string;
  language: string | null;
  days_played: number;
  puzzle_no: number | null;
  due: { mode?: string; continent?: string | null; mystery?: boolean } | null;
  token: string;
};

const F = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const H = "'Arial Black', 'Helvetica Neue', Arial, sans-serif";

export function winbackEmail(d: WinbackData, site: string) {
  const lang = (d.language ?? "en").slice(0, 2);
  const t = WINBACK[lang] ?? WINBACK.en;
  const dir = lang === "ar" ? "rtl" : "ltr";
  const region =
    d.due?.mode === "world"
      ? t.world
      : d.due?.mystery
        ? t.mystery
        : (t.regions[d.due?.continent ?? ""] ?? t.mystery);
  const icon = d.due?.mode === "world" ? "🌍" : d.due?.mystery ? "❓" : "🗺️";
  const play = `${site}/?utm_source=winback&utm_medium=email`;
  const off = `${site}/unsubscribe?u=${encodeURIComponent(d.user_id)}&t=${encodeURIComponent(d.token)}`;
  const no = d.puzzle_no ? ` · #${d.puzzle_no}` : "";
  const html = `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(t.subject)}</title>
<style>body{margin:0;padding:0;background:#f5ecd9}@media (max-width:620px){.cz-card{width:100%!important;border-radius:0!important}.cz-pad{padding-left:22px!important;padding-right:22px!important}.cz-h1{font-size:26px!important;line-height:32px!important}a.cz-btn{display:block!important;padding:16px 18px!important}}</style></head>
<body style="margin:0;padding:0;background:#f5ecd9">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(t.preheader.replace("{region}", region))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5ecd9" style="background:#f5ecd9"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" class="cz-card" width="600" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="width:600px;max-width:600px;background:#fffaf0;border-radius:24px;overflow:hidden;border:1px solid #e7dcc6">
<tr><td bgcolor="#0c1726" style="background:#0c1726;padding:26px 32px 22px" class="cz-pad">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" dir="ltr"><tr>
<td width="44" height="44" align="center" valign="middle" style="width:44px;height:44px;border-radius:22px;border:3px solid #e8d9b5;font-family:${H};font-size:24px;font-weight:900;color:#ff6a3d;line-height:40px">K</td>
<td style="padding-left:12px;font-family:${H};font-size:22px;font-weight:900;letter-spacing:1px;color:#f4ecda">KLI<span style="color:#2fd1a6">MINATE</span></td></tr></table>
<p style="margin:18px 0 0;font-family:${F};font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#e6a417">${esc(t.kicker)}</p></td></tr>
<tr><td height="6" bgcolor="#ff6a3d" style="height:6px;line-height:6px;font-size:0;background:#ff6a3d">&nbsp;</td></tr>
<tr><td class="cz-pad" style="padding:34px 40px 30px;font-family:${F};color:#14283b">
<h1 class="cz-h1" style="margin:0 0 14px;font-family:${H};font-size:30px;line-height:36px;font-weight:900;color:#14283b">${esc(t.title)}</h1>
<p style="margin:0;font-size:16px;line-height:1.6;color:#14283b">${esc(t.body)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;background:#0c1726;border-radius:18px"><tr><td style="padding:18px 22px">
<p style="margin:0;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#e6a417">${esc(t.today)}${esc(no)}</p>
<p style="margin:6px 0 0;font-family:${H};font-size:24px;line-height:30px;font-weight:900;color:#f4ecda">${icon} ${esc(region)}</p></td></tr></table>
${d.days_played > 1 ? `<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#566779">🔥 ${esc(t.days.replace("{n}", String(d.days_played)))}</p>` : ""}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:28px auto 8px"><tr><td align="center" bgcolor="#0e9a78" style="border-radius:14px;border-bottom:4px solid #0a7a5f">
<a href="${play}" target="_blank" class="cz-btn" style="display:inline-block;padding:16px 34px;font-family:${H};font-size:16px;font-weight:900;letter-spacing:1.5px;color:#ffffff;text-decoration:none;border-radius:14px">${esc(t.button)}</a></td></tr></table>
</td></tr>
<tr><td class="cz-pad" style="padding:20px 40px 28px;border-top:1px solid #e7dcc6;font-family:${F};font-size:13px;line-height:1.5;color:#566779">
<p style="margin:0">${esc(t.why)} <a href="${off}" target="_blank" style="color:#566779;text-decoration:underline">${esc(t.off)}</a></p>
<p style="margin:10px 0 0;font-size:12px">Kliminate · the geography elimination game</p></td></tr>
</table></td></tr></table></body></html>`;
  const text = `${t.title}\n\n${t.body}\n\n${t.today}${no}: ${region}\n\n${play}\n\n${t.why}\n${t.off}: ${off}`;
  return { subject: t.subject, html, text, unsubscribe: off };
}

export async function sendWinback(
  to: string,
  d: WinbackData,
  site: string,
  from: string,
  resendKey: string,
) {
  const m = winbackEmail(d, site);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: m.subject,
      html: m.html,
      text: m.text,
      headers: { "List-Unsubscribe": `<${m.unsubscribe}>` },
    }),
  });
  if (!res.ok)
    throw new Error(
      `resend ${res.status}: ${(await res.text()).slice(0, 200)}`,
    );
}
