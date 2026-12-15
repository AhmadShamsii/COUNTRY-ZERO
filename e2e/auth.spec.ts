import { test, expect } from '@playwright/test';
import { login, newUser, PASSWORD } from './helpers';

test('E2E-01 lobby: headline, four actions, no navbar, footer and the How to Play modal', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('lobby-headline')).toContainText('One hidden country. Eliminate the rest.');
  for (const id of ['play-daily', 'open-archive', 'open-howto']) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(page.getByTestId('top-controls')).toBeVisible();
  await page.getByTestId('lobby-menu-btn').click();
  await expect(page.getByTestId('lobby-menu')).toContainText('Scoring');
  await page.keyboard.press('Escape');
  await page.getByTestId('open-howto').click();
  const dlg = page.getByTestId('how-to-play');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('three daily challenges, 100 points each');
  // How scoring works: starting points per mode, -1 per miss and per wrong pick, no time penalty.
  const guide = dlg.getByTestId('scoring-guide');
  await expect(guide).toContainText('How scoring works');
  await expect(guide.getByTestId('scoring-world')).toHaveText('100');
  await expect(guide.locator('[data-continent="europe"]')).toContainText('25');
  await expect(guide.locator('[data-continent="asia"]')).toContainText('25');
  await expect(guide).toContainText('No time penalties.');
  await expect(dlg).toContainText('Leave exactly one country remaining to win');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test('E2E-02 registration creates an account and returns to the lobby with today’s challenges', async ({ page }) => {
  const email = `e2e-reg-${Date.now()}@example.test`;
  await page.goto('/register');
  await page.fill('#name', 'Reg Tester');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('slot-1')).toBeVisible();
  await expect(page.getByTestId('account-menu')).toContainText('Reg Tester');
});

test('E2E-03 wrong password shows an error and stays on login', async ({ page }) => {
  const u = await newUser();
  await page.goto('/login');
  await page.fill('#email', u.email);
  await page.fill('#password', 'wrong-password');
  await page.click('button[type=submit]');
  await expect(page.getByRole('alert')).toContainText('incorrect');
  await expect(page).toHaveURL(/\/login/);
});

test('E2E-04 account-only routes redirect to login and return afterwards', async ({ page }) => {
  const u = await newUser();
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile/);
  await page.fill('#email', u.email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  await expect(page).toHaveURL(/\/profile$/);
});

test('E2E-05 session persists across reload and logout clears it', async ({ page }) => {
  const u = await newUser({ name: 'Persist Me' });
  await login(page, u.email);
  await page.reload();
  await expect(page.getByTestId('slot-1')).toBeVisible();
  await page.getByTestId('account-menu').click();
  await page.getByTestId('menu-logout').click();
  await expect(page.getByTestId('account-menu')).toHaveText('Log in');
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login/);
});
