import { test, expect } from '@playwright/test';
import { login, newUser, startDaily, truthFor, selectViaHook, waitForMap, playRoundPerfect, q } from './helpers';

test.describe('gameplay', () => {
  test.beforeEach(async ({ page }) => {
    const u = await newUser();
    await login(page, u.email);
  });

  test('E2E-06 map loads and a map click selects the same country as the list', async ({ page }) => {
    const id = await startDaily(page);
    await waitForMap(page);
    const t = await truthFor(id);
    // Pick a large, active country to click on the map.
    const BIG = ['BRA', 'DZA', 'CHN', 'RUS', 'FRA', 'USA', 'COD', 'AUS', 'ARG', 'IND', 'SDN', 'KAZ', 'DEU', 'POL', 'ESP', 'CAN', 'MEX', 'TCD', 'NER', 'LBY', 'MNG', 'IRN', 'SAU', 'PER', 'COL', 'BOL', 'UKR', 'SWE', 'NOR', 'FIN', 'ETH', 'AGO', 'MLI', 'ZAF'];
    const target = t.active.find((c) => BIG.includes(c) && c !== t.hidden)!;
    expect(target).toBeTruthy();
    await page.evaluate(() => (window as any).__czMap.ready());
    await page.waitForTimeout(500);
    const pt = await page.evaluate((cid) => (window as any).__czMap.project(cid), target);
    const box = await page.getByTestId('world-map').boundingBox();
    await page.mouse.click(box!.x + pt.x, box!.y + pt.y);
    await expect(page.locator(`[data-country="${target}"]`)).toHaveAttribute('data-state', 'selected');
    await expect(page.getByTestId('selected-count')).toContainText('1 selected');
    // Toggling in the list deselects it again (two-way sync).
    await page.locator(`[data-country="${target}"]`).click();
    await expect(page.getByTestId('selected-count')).toContainText('0 selected');
  });

  test('E2E-24 the question stays hidden until the map loads, and a failed map can be retried', async ({ page }) => {
    // Hold the tileset back so the loading state is observable, then fail it once.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/map/world.pmtiles', async (route) => {
      await held;
      await route.fulfill({ status: 503, body: 'unavailable' });
    });
    await startDaily(page);
    await expect(page.getByTestId('statement-pending')).toBeVisible();
    await expect(page.getByTestId('statement')).not.toContainText('Eliminate');
    await expect(page.getByTestId('submit-btn')).toBeDisabled();
    release();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-map-status', 'error');
    // With the map unavailable the list still works, so the question is shown.
    await expect(page.getByTestId('statement-pending')).toHaveCount(0);
    await expect(page.getByTestId('submit-btn')).toBeEnabled();
    await page.unroute('**/map/world.pmtiles');
    await page.getByTestId('map-retry').click();
    await waitForMap(page);
    await expect(page.getByTestId('statement')).not.toHaveText('');
  });

  test('E2E-07 search the list and select a country', async ({ page }) => {
    const id = await startDaily(page);
    const t = await truthFor(id);
    const [{ name }] = await q(`select name from public.countries where id = $1`, [t.active.find((c) => c !== t.hidden)]);
    await page.getByTestId('country-search').fill(name.slice(0, 5));
    const row = page.locator('[data-state=active]').filter({ hasText: name }).first();
    await row.click();
    await expect(page.getByTestId('selected-count')).toContainText('1 selected');
    await page.getByTestId('clear-btn').click();
    await expect(page.getByTestId('selected-count')).toContainText('0 selected');
  });

  test('E2E-08 a perfect round costs no points and eliminates the matches', async ({ page }) => {
    const id = await startDaily(page);
    const before = Number(await page.getByTestId('points').textContent());
    const t = await playRoundPerfect(page, id);
    await expect(page.getByTestId('points')).toHaveText(String(before));
    await expect(page.getByTestId('round-label')).toContainText('Round 2');
    await expect(page.locator(`[data-country="${t.eliminated[0]}"]`)).toHaveAttribute('data-state', 'eliminated');
  });

  test('E2E-09 mistakes cost one point each (missed + wrong)', async ({ page }) => {
    const id = await startDaily(page);
    const t = await truthFor(id);
    const wrong = t.active.find((c) => !t.eliminated.includes(c) && c !== t.hidden)!;
    const picked = t.eliminated.slice(1); // miss exactly one
    await selectViaHook(page, [...picked, wrong]);
    await page.getByTestId('submit-btn').click();
    await expect(page.getByTestId('points-lost')).toContainText('−2 points');
    await page.getByTestId('review-continue').click();
    await expect(page.getByTestId('points')).toHaveText('98');
  });

  test('E2E-10 submitting nothing asks for confirmation', async ({ page }) => {
    const id = await startDaily(page);
    const t = await truthFor(id);
    await page.getByTestId('submit-btn').click();
    await expect(page.getByTestId('confirm-empty')).toBeVisible();
    await page.getByTestId('confirm-empty-yes').click();
    await expect(page.getByTestId('points-lost')).toContainText(`−${t.eliminated.length} point`);
  });

  test('E2E-11 non-playable entities explain why', async ({ page }) => {
    await startDaily(page);
    await page.getByTestId('country-search').fill('Kosovo');
    await page.locator('[data-country="X_KOS"]').click();
    await expect(page.getByTestId('disabled-dialog')).toContainText('not a UN member or observer state');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('disabled-dialog')).toBeHidden();
    await page.getByTestId('country-search').fill('Greenland');
    await page.locator('[data-country="X_GRL"]').click();
    await expect(page.getByTestId('disabled-dialog')).toContainText('Denmark');
  });

  test('E2E-12 progress survives a reload (resume)', async ({ page }) => {
    const id = await startDaily(page);
    await playRoundPerfect(page, id);
    await page.reload();
    await expect(page.getByTestId('round-label')).toContainText('Round 2');
    await page.goto('/');
    await page.getByTestId('resume-btn').click();
    await expect(page).toHaveURL(new RegExp(`/play/${id}`));
  });

  test('E2E-13 a network failure keeps the selection and retry succeeds once', async ({ page }) => {
    const id = await startDaily(page);
    const t = await truthFor(id);
    await selectViaHook(page, t.eliminated);
    let fail = true;
    await page.route('**/rest/v1/rpc/submit_round', (route) => (fail ? ((fail = false), route.abort('failed')) : route.continue()));
    await page.getByTestId('submit-btn').click();
    await expect(page.getByRole('alert').first()).toContainText(/Connection problem/);
    await expect(page.getByTestId('selected-count')).toContainText(String(t.eliminated.length));
    await page.getByTestId('submit-btn').click();
    await expect(page.getByTestId('points-lost')).toContainText('Perfect');
    const [{ n }] = await q(`select count(*)::int n from public.attempt_rounds where attempt_id = $1`, [id]);
    expect(n).toBe(1);
  });
});
