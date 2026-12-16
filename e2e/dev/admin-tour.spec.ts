import { test } from '@playwright/test';
import { login, newUser, makeAdmin } from '../helpers';

// Screenshot tour of the admin sections (dev only: runs when SHOTS_DIR is set).
test.skip(!process.env.SHOTS_DIR, 'set SHOTS_DIR to take screenshots');
test('admin tour', async ({ page }) => {
  test.setTimeout(240_000);
  const u = await newUser();
  await makeAdmin(u.id);
  await login(page, u.email);
  const dir = process.env.SHOTS_DIR!;
  for (const [path, name] of [
    ['/admin', 'overview'],
    ['/admin/questions', 'library'],
    ['/admin/discovery', 'discovery'],
    ['/admin/settings', 'settings'],
    ['/admin/sources', 'sources'],
  ] as const) {
    await page.goto(path);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  }
  await page.goto('/admin/questions');
  await page.getByTestId('library-row').first().click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${dir}/drawer.png` });
  await page.goto('/admin/algorithm');
  await page.getByTestId('algo-run').click();
  await page.getByTestId('algo-summary').or(page.getByTestId('algo-failed')).waitFor({ timeout: 120_000 });
  await page.screenshot({ path: `${dir}/algorithm.png`, fullPage: true });
  await page.getByTestId('site-menu-btn').click();
  await page.getByTestId('menu-theme').click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${dir}/algorithm-dark.png` });
});
