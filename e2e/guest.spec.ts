import { test, expect } from '@playwright/test';
import { browserUserId, login, makeAdmin, newUser, playToWin, q, PASSWORD, truthFor, selectViaHook } from './helpers';

test('E2E-28 a first-time visitor plays as a guest without signing up', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-daily').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  await expect(page.getByTestId('hud')).toBeVisible();
  const uid = await browserUserId(page);
  const [u] = await q(`select is_anonymous from auth.users where id = $1`, [uid]);
  expect(u.is_anonymous).toBe(true);
  const [p] = await q(`select display_name from public.profiles where user_id = $1`, [uid]);
  expect(p.display_name).toMatch(/^Guest /);
  await page.getByTestId('account-menu').click();
  await expect(page.getByText(/Playing as Guest/)).toBeVisible();
});

test('E2E-29 guests see "Save your progress" before the next challenge, never mid-game; Later starts the game', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-daily').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  const id = page.url().split('/play/')[1];
  // No reminder during the first game.
  await expect(page.getByTestId('signin-prompt')).toHaveCount(0);
  await playToWin(page, id);
  await page.getByTestId('play-another').click();
  const prompt = page.getByTestId('signin-prompt');
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('Save your progress');
  await expect(prompt).toContainText('Create an account to keep your progress and access your game history across devices.');
  await expect(prompt.getByTestId('google-signin')).toBeVisible();
  await prompt.getByTestId('signin-prompt-later').click();
  await page.waitForURL((u) => u.pathname.startsWith('/play/') && !u.pathname.endsWith(id));
  const uid = await browserUserId(page);
  const [s] = await q(`select signin_prompt_mark from public.player_state where user_id = $1`, [uid]);
  expect(s.signin_prompt_mark).toBe(1);
});

test('E2E-30 signing up after playing as a guest keeps the guest’s games', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-daily').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  const id = page.url().split('/play/')[1];
  await playToWin(page, id);
  const guestId = await browserUserId(page);
  await page.goto('/register');
  await expect(page.getByText('Your guest progress will move to this account.')).toBeVisible();
  await page.fill('#name', 'Claimer');
  await page.fill('#email', `e2e-claim-${Date.now()}@example.test`);
  await page.fill('#password', PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/saved to your account/)).toBeVisible();
  const accountId = await browserUserId(page);
  expect(accountId).not.toBe(guestId);
  const [a] = await q(`select user_id, status from public.attempts where id = $1`, [id]);
  expect(a).toEqual({ user_id: accountId, status: 'won' });
  await expect(page.getByTestId('slot-1')).toContainText('Won');
  // Signed-in players never get the reminder.
  await page.getByTestId('play-daily').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  await expect(page.getByTestId('signin-prompt')).toHaveCount(0);
});

test('E2E-31 Continents: pick a continent, every region starts with 25 points, unlimited and no cooldown', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-continents').click();
  await expect(page.getByTestId('continent-dialog')).toContainText('Every region starts with 25 points');
  await expect(page.getByTestId('continent-points-africa')).toContainText('25');
  await expect(page.getByTestId('continent-points-europe')).toContainText('25');
  await page.getByTestId('continent-africa').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  const id = page.url().split('/play/')[1];
  await expect(page.getByTestId('hud')).toContainText('Africa');
  await expect(page.getByTestId('points')).toContainText('25/25');
  await expect(page.getByTestId('start-points')).toContainText('You start with 25 points');
  // Lose quickly, then play again at once: no cooldown.
  await q(`update public.attempts set mistakes_remaining = 1 where id = $1`, [id]);
  await page.reload();
  await expect(page.getByTestId('points')).toContainText('1/14');
  await expect(page.getByTestId('low-points')).toBeVisible();
  const t = await truthFor(id);
  await selectViaHook(page, [t.active.find((c) => !t.eliminated.includes(c) && c !== t.hidden)!]);
  await page.getByTestId('submit-btn').click();
  await expect(page.getByTestId('game-outcome')).toHaveAttribute('data-outcome', 'loss');
  await page.getByTestId('outcome-details').click();
  await page.waitForURL(/\/results\//);
  await expect(page.getByTestId('result-title')).toHaveText('Out of points');
  await expect(page.getByTestId('cooldown-note')).toHaveCount(0);
  await page.getByTestId('play-another').click();
  // First finished game as a guest: the save-progress reminder comes first.
  await page.getByTestId('signin-prompt-later').click();
  await page.waitForURL((u) => u.pathname.startsWith('/play/') && !u.pathname.endsWith(id));
  await expect(page.getByTestId('hud')).toContainText('Africa');
  const uid = await browserUserId(page);
  const [st] = await q(`select cooldown_until from public.player_state where user_id = $1`, [uid]);
  expect(st.cooldown_until).toBeNull();
});

test('E2E-32 lobby map: pan/zoom controls and a hover tooltip with flag and name', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('lobby-map')).toHaveAttribute('data-map-status', 'ready', { timeout: 30_000 });
  await page.evaluate(() => (window as any).__czLobby.ready());
  await page.waitForTimeout(400);
  const pt = await page.evaluate(() => (window as any).__czLobby.project('BRA'));
  const box = (await page.getByTestId('lobby-map').boundingBox())!;
  await page.mouse.move(box.x + pt.x, box.y + pt.y);
  const tip = page.getByTestId('lobby-map-tooltip');
  await expect(tip).toContainText('Brazil');
  await expect(tip.locator('[data-flag]')).toHaveAttribute('data-flag', 'br');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  // Clicking a country on the lobby map selects nothing and opens nothing.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(/\/$/);
});

test('E2E-33 sound toggle and the typing question respect the player', async ({ page }) => {
  await page.goto('/');
  // Sound is on by default (the audio system's default); muting is remembered.
  const btn = page.getByTestId('sound-toggle');
  await expect(btn).toHaveAttribute('data-muted', '0');
  await btn.click();
  await expect(btn).toHaveAttribute('data-muted', '1');
  await page.reload();
  await expect(page.getByTestId('sound-toggle')).toHaveAttribute('data-muted', '1');
  // Reduced motion: the statement appears in full at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByTestId('play-daily').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  await expect(page.getByTestId('question-panel')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.cz-caret')).toHaveCount(0);
});

test('E2E-34 admins review question reports from the moderation queue', async ({ page, browser }) => {
  // A player files a report.
  const p = await newUser();
  await login(page, p.email);
  await page.getByTestId('play-daily').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toBeVisible();
  const id = page.url().split('/play/')[1];
  const t = await truthFor(id);
  await selectViaHook(page, t.eliminated);
  await page.getByTestId('submit-btn').click();
  await page.getByTestId('report-open').click();
  await page.getByTestId('report-explanation').fill('E2E report: please double-check this statement.');
  await page.getByTestId('report-submit').click();
  await expect(page.getByTestId('report-dialog')).toContainText('will be reviewed');
  const [{ rid }] = await q(`select id as rid from public.question_reports where attempt_id = $1`, [id]);

  const admin = await newUser({ name: 'Report Admin' });
  await makeAdmin(admin.id);
  const ctx = await browser.newContext();
  const ap = await ctx.newPage();
  await login(ap, admin.email);
  await ap.goto('/admin/reports');
  const card = ap.getByTestId(`report-${rid}`);
  await expect(card).toContainText('E2E report');
  await card.getByRole('button', { name: 'Accept' }).click();
  // It leaves the pending queue and shows as accepted under "All".
  await expect(card).toHaveCount(0);
  await ap.getByRole('combobox', { name: 'Status filter' }).selectOption('');
  await expect(ap.getByTestId(`report-${rid}`)).toContainText('accepted');
  const [r] = await q(`select status from public.question_reports where id = $1`, [rid]);
  expect(r.status).toBe('accepted');
  await ctx.close();
});
