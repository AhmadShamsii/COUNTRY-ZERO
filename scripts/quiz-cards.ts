/**
 * Renders the quiz of the day as two 1080x1350 JPEG cards (the daily post kit look): the question, then the answer
 * with flags. Used by scripts/social-post.ts; also handy by hand: pnpm quiz:cards [YYYY-MM-DD] [outdir]
 * Needs Playwright's Chromium (CI: pnpm exec playwright install --with-deps chromium).
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { esc, type Quiz } from '../pages-lib/quiz.ts';
import { questionText } from '../pages-lib/daily-quiz.ts';

const ROOT = resolve(import.meta.dirname, '..');
const file = (p: string) => `file://${join(ROOT, p)}`;
const BUNGEE = file('node_modules/@fontsource/bungee/files/bungee-latin-400-normal.woff2');
const NUNITO = file('node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2');

const css = `@font-face{font-family:B;src:url(${BUNGEE})}@font-face{font-family:N;src:url(${NUNITO});font-weight:200 1000}
*{box-sizing:border-box;margin:0}body{width:1080px;height:1350px;background:#f5ecd9;color:#0c1726;font-family:N,sans-serif;display:flex;flex-direction:column;padding:80px 76px}
.top{display:flex;align-items:center;gap:22px}.top img{width:92px}.wm{font:64px B}.wm span{color:#2e9e5b}
.tag{margin-top:56px;font:800 34px N;color:#ff6a3d;letter-spacing:.08em;text-transform:uppercase}
h1{font:900 76px/1.1 N;margin-top:18px}.n{font:280px/1 B;color:#ff6a3d;margin-top:30px}
.hint{margin-top:auto;font:800 40px N}.url{background:#0c1726;color:#f5ecd9;border-radius:999px;padding:22px 40px;font:800 44px N;align-self:flex-start;margin-top:26px}
ul{list-style:none;padding:0;margin-top:44px;display:grid;grid-template-columns:1fr 1fr;gap:22px 36px}li{display:flex;align-items:center;gap:22px;font:800 46px N}
li img{width:84px;height:60px;object-fit:cover;border-radius:8px;box-shadow:0 0 0 3px #0c172622}.fact{margin-top:40px;font:700 34px/1.35 N;background:#fff8ea;border:4px solid #0c1726;border-radius:24px;padding:26px 30px}`;

const head = `<div class="top"><img src="${file('public/favicon.svg')}"><div class="wm">KLI<span>MINATE</span></div></div>`;
const flag = (iso2: string) => (existsSync(join(ROOT, `public/flags/${iso2}.svg`)) ? `<img src="${file(`public/flags/${iso2}.svg`)}">` : '');

export function cardHtml(q: Pick<Quiz, 's' | 'n' | 'f' | 'x'>): { question: string; answer: string } {
  const page = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`;
  const question = `${head}<div class="tag">Daily geography quiz</div><h1>${esc(questionText(q).replace(/ 🌍$/, ''))}</h1><div class="n">${q.n.length}</div><div class="hint">Reply with your answer. It's revealed tomorrow.</div><div class="url">kliminate.com</div>`;
  const small = q.n.length > 8 ? ' style="font-size:36px"' : '';
  const fact = q.x && q.n.length <= 10 ? `<div class="fact">💡 ${esc(q.x)}</div>` : '';
  const answer = `${head}<div class="tag">Answer</div><ul>${q.n.map((n, i) => `<li${small}>${flag(q.f[i])}${esc(n)}</li>`).join('')}</ul>${fact}<div class="hint" style="margin-top:auto">Now find them on the map 👇</div><div class="url">kliminate.com</div>`;
  return { question: page(question), answer: page(answer) };
}

/** Writes question.jpg and answer.jpg (under Bluesky's 1 MB image limit) and returns their paths. */
export async function renderCards(q: Pick<Quiz, 's' | 'n' | 'f' | 'x'>, outDir: string): Promise<{ question: string; answer: string }> {
  mkdirSync(outDir, { recursive: true });
  const html = cardHtml(q);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
    const out = { question: join(outDir, 'question.jpg'), answer: join(outDir, 'answer.jpg') };
    for (const k of ['question', 'answer'] as const) {
      // A file:// page, so the fonts, logo and flags (file:// URLs) are allowed to load.
      const tmp = join(outDir, `${k}.html`);
      writeFileSync(tmp, html[k]);
      await page.goto(`file://${resolve(tmp)}`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: out[k], type: 'jpeg', quality: 86 });
      rmSync(tmp);
    }
    return out;
  } finally {
    await browser.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { pick } = await import('../pages-lib/daily-quiz.ts');
  const { fetchQuizzes } = await import('./social-post.ts');
  const day = process.argv[2] ?? new Date().toISOString().slice(0, 10);
  const q = pick(await fetchQuizzes(), day);
  console.log(q.slug, await renderCards(q, process.argv[3] ?? `quiz-cards/${day}`));
}
