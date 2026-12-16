import { test, expect } from '@playwright/test';
import { login, newUser, q } from './helpers';

test('E2E-19 switching to Arabic flips to RTL, translates the UI and persists', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  await page.getByTestId('site-menu-btn').click();
  await page.locator('[data-lang="ar"]').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.getByTestId('lobby-headline')).toContainText('دولة واحدة مخفية. أقصِ البقية.');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect.poll(async () => (await q(`select language from public.profiles where user_id = $1`, [u.id]))[0].language).toBe('ar');
});

test('E2E-20 every supported language renders the lobby and the game without missing keys', async ({ page }) => {
  for (const lang of ['es', 'fr', 'de', 'pt', 'ar', 'en']) {
    await page.addInitScript((l) => localStorage.setItem('cz.lang', l), lang);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.getByTestId('site-menu-btn').click();
    await page.getByTestId('menu-howto').click();
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/\b(home|nav|game|common|lobby|howto|footer|hud|results|report|final)\.[a-zA-Z]+/);
    await page.keyboard.press('Escape');
  }
});
