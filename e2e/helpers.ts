import { expect, type Page } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Direct DB access for test setup and for reading the ground truth (never available to the browser). */
export const db = new pg.Pool({ connectionString: process.env.TEST_DB_URL ?? 'postgresql://postgres@127.0.0.1:54322/postgres', max: 4 });
export const q = async <T = any>(text: string, params: unknown[] = []) => (await db.query(text, params)).rows as T[];

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
export const API = env.VITE_SUPABASE_URL;
export const ANON_KEY = env.VITE_SUPABASE_ANON_KEY;
const ANON = ANON_KEY;
export const PASSWORD = 'e2e-pass-1234';

/** Creates a confirmed account through the real Auth API. */
export async function newUser(opts: { tz?: string; name?: string; lang?: string } = {}) {
  const email = `e2e-${randomUUID().slice(0, 10)}@example.test`;
  const res = await fetch(`${API}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, data: { display_name: opts.name ?? `E2E ${email.slice(4, 9)}`, timezone: opts.tz ?? 'UTC', language: opts.lang ?? 'en' } }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`signup failed: ${JSON.stringify(body)}`);
  return { email, id: body.user?.id ?? body.id };
}

export async function makeAdmin(uid: string) {
  await q(`insert into public.user_roles (user_id, role, granted_by) values ($1, 'admin', 'e2e') on conflict do nothing`, [uid]);
}

export async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  await expect(page).not.toHaveURL(/\/login/);
}

/** Id of the signed-in browser user (guest or account), read from the stored Supabase session. */
export async function browserUserId(page: Page): Promise<string> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('cz.auth') ?? '{}')?.user?.id as string);
}

/** Starts today's next available challenge from the home page and returns the attempt id. */
export async function startDaily(page: Page) {
  await page.goto('/');
  await page.getByTestId('play-daily').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  return page.url().split('/play/')[1];
}

export async function truthFor(attemptId: string) {
  const [a] = await q(`select challenge_id, current_round, status from public.attempts where id = $1`, [attemptId]);
  const [r] = await q(`select active_before, eliminated_ids from public.challenge_rounds where challenge_id = $1 and round_no = $2`, [a.challenge_id, a.current_round]);
  const [c] = await q(`select hidden_country_id, round_count from public.challenges where id = $1`, [a.challenge_id]);
  return { round: a.current_round as number, status: a.status as string, active: r?.active_before as string[], eliminated: r?.eliminated_ids as string[], hidden: c.hidden_country_id as string, rounds: c.round_count as number, challengeId: a.challenge_id as string };
}

export async function selectViaHook(page: Page, ids: string[]) {
  await page.evaluate((list) => {
    const g = (window as unknown as { __czGame: { toggle: (id: string) => void } }).__czGame;
    for (const id of list) g.toggle(id);
  }, ids);
}

/** Plays the current round perfectly through the UI (selection via hook, submit + review via real buttons). */
export async function playRoundPerfect(page: Page, attemptId: string) {
  const t = await truthFor(attemptId);
  await selectViaHook(page, t.eliminated);
  await expect(page.getByTestId('selected-count')).toHaveText(String(t.eliminated.length));
  await page.getByTestId('submit-btn').click();
  if (t.round >= t.rounds) {
    // The final round goes straight to the dedicated end-of-game screen (no ordinary round modal).
    await expect(page.getByTestId('game-outcome')).toBeVisible();
    await expect(page.getByTestId('review')).toHaveCount(0);
    return t;
  }
  await expect(page.getByTestId('review')).toBeVisible();
  await expect(page.getByTestId('points-lost')).toHaveText('0');
  await page.getByTestId('review-continue').click();
  return t;
}

/** Plays every round perfectly and stops on the WIN screen (call openDetails to reach the results page). */
export async function playToWinScreen(page: Page, attemptId: string) {
  for (;;) {
    const t = await playRoundPerfect(page, attemptId);
    if (t.round >= t.rounds) return t;
    await expect(page.getByTestId('round-label')).toHaveText(`${t.round + 1}/${t.rounds}`);
  }
}

export async function playToWin(page: Page, attemptId: string) {
  await playToWinScreen(page, attemptId);
  await expect(page.getByTestId('game-outcome')).toHaveAttribute('data-outcome', 'win');
  await page.getByTestId('outcome-details').click();
  await page.waitForURL(/\/results\//);
}

export const waitForMap = (page: Page) => expect(page.getByTestId('world-map')).toHaveAttribute('data-map-status', 'ready', { timeout: 30_000 });
