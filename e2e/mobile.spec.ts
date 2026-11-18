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
  await expect(page.getByTestId('selected-count')).toContainText('1 selected');
  await page.getByTestId('toggle-list').click();
  await expect(page.getByTestId('world-map')).toBeVisible();
  // No horizontal overflow on a phone.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
