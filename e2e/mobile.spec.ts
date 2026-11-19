import { test, expect } from '@playwright/test';
import { login, newUser, q, startDaily, truthFor } from './helpers';

test('E2E-23 mobile: list drawer opens, selection works, and the map stays usable', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  const id = await startDaily(page);
  const t = await truthFor(id);
  await expect(page.getByTestId('country-list')).toBeHidden();
  await page.getByTestId('toggle-list').click();
  await expect(page.getByTestId('country-list')).toBeVisible();
  const target = t.active.find((c) => c !== t.hidden)!;
  const [{ name }] = await q(`select name from public.countries where id = $1`, [target]);
  await page.getByTestId('country-search').fill(name);
  await page.locator(`[data-country="${target}"]`).click();
  await expect(page.getByTestId('selected-count')).toHaveText('1');
  await page.getByTestId('toggle-list').click();
  await expect(page.getByTestId('world-map')).toBeVisible();
  // No horizontal overflow on a phone.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // The action buttons stay on screen.
  await expect(page.getByTestId('submit-btn')).toBeInViewport();
});

test('E2E-35 mobile lobby: actions and map fit the screen; modals are centered', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('play-daily')).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByTestId('open-archive').click();
  const dlg = page.getByTestId('archive-dialog');
  await expect(dlg).toBeVisible();
  const bb = (await dlg.boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(Math.abs(bb.x + bb.width / 2 - vw / 2)).toBeLessThan(4);
  expect(bb.x).toBeGreaterThanOrEqual(0);
});
