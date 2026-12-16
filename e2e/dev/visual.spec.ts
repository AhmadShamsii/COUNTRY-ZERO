// Screenshot tour used during development (not part of the regular suite: runs only with SHOTS_DIR set).
import { test, expect } from '@playwright/test';
import { login, newUser, playToWinScreen, startDaily, waitForMap } from '../helpers';

const dir = process.env.SHOTS_DIR;
test.skip(!dir, 'set SHOTS_DIR to take screenshots');

for (const theme of ['light', 'dark'] as const) {
  test(`tour ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('cz.theme', t), theme);
    const u = await newUser({ name: `Tour ${theme}` });
    await login(page, u.email);
    await page.goto('/');
    await expect(page.getByTestId('lobby-map')).toHaveAttribute('data-map-status', 'ready', { timeout: 30_000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${dir}/${theme}-lobby.png` });
    await page.getByTestId('site-menu-btn').click();
    await page.getByTestId('menu-howto').click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${theme}-howto.png` });
    await page.keyboard.press('Escape');
    const id = await startDaily(page);
    await waitForMap(page);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${dir}/${theme}-play.png` });
    await playToWinScreen(page, id);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${dir}/${theme}-win.png` });
    await page.getByTestId('outcome-details').click();
    await page.waitForURL(/\/results\//);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${dir}/${theme}-results.png`, fullPage: true });
  });
}
