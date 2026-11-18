import { test, expect } from '@playwright/test';
import { login, newUser, PASSWORD } from './helpers';

test('E2E-01 landing page for guests and How to Play modal', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('195 countries');
  await page.getByTestId('open-howto').click();
  const dlg = page.getByTestId('how-to-play');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Mistakes cost points');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test('E2E-02 registration creates an account and shows today’s challenges', async ({ page }) => {
  const email = `e2e-reg-${Date.now()}@example.test`;
  await page.goto('/register');
  await page.fill('#name', 'Reg Tester');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('slot-1')).toBeVisible();
  await expect(page.getByText("Today's challenges")).toBeVisible();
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

test('E2E-04 protected routes redirect to login and return afterwards', async ({ page }) => {
  const u = await newUser();
  await page.goto('/archive');
  await expect(page).toHaveURL(/\/login\?next=%2Farchive/);
  await page.fill('#email', u.email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  await expect(page).toHaveURL(/\/archive$/);
  await expect(page.getByTestId('calendar')).toBeVisible();
});

test('E2E-05 session persists across reload and logout clears it', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  await page.reload();
  await expect(page.getByTestId('slot-1')).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('link', { name: 'Log in' }).first()).toBeVisible();
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login/);
});
