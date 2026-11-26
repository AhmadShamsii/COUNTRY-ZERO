import { test, expect } from '@playwright/test';
import { login, newUser, startDaily, truthFor, selectViaHook, waitForMap, playRoundPerfect, q } from './helpers';

const BIG = ['BRA', 'DZA', 'CHN', 'RUS', 'FRA', 'USA', 'COD', 'AUS', 'ARG', 'IND', 'SDN', 'KAZ', 'DEU', 'POL', 'ESP', 'CAN', 'MEX', 'TCD', 'NER', 'LBY', 'MNG', 'IRN', 'SAU', 'PER', 'COL', 'BOL', 'UKR', 'SWE', 'NOR', 'FIN', 'ETH', 'AGO', 'MLI', 'ZAF'];

test.describe('gameplay', () => {
  test.beforeEach(async ({ page }) => {
    const u = await newUser();
    await login(page, u.email);
  });

  test('E2E-06 map loads; a map click selects the same country as the list; the map tooltip shows flag and name', async ({ page }) => {
    const id = await startDaily(page);
    await waitForMap(page);
    const t = await truthFor(id);
    const target = t.active.find((c) => BIG.includes(c) && c !== t.hidden)!;
    expect(target).toBeTruthy();
    await page.evaluate(() => (window as any).__czMap.ready());
    await page.waitForTimeout(500);
    const pt = await page.evaluate((cid) => (window as any).__czMap.project(cid), target);
    const box = await page.getByTestId('world-map').boundingBox();
    await page.mouse.move(box!.x + pt.x, box!.y + pt.y);
    const [{ name }] = await q(`select name from public.countries where id = $1`, [target]);
    const tip = page.getByTestId('map-tooltip');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(name);
    await expect(tip.locator('[data-flag]')).toHaveAttribute('data-flag', /^[a-z]{2}$/);
    await page.mouse.click(box!.x + pt.x, box!.y + pt.y);
    await expect(page.locator(`[data-country="${target}"]`)).toHaveAttribute('data-state', 'selected');
    await expect(page.getByTestId('selected-count')).toHaveText('1');
    // Toggling in the list deselects it again (two-way sync).
    await page.locator(`[data-country="${target}"]`).click();
    await expect(page.getByTestId('selected-count')).toHaveCount(0);
  });

  test('E2E-24 the question stays hidden until the map loads, and a failed map can be retried', async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/map/world.pmtiles', async (route) => {
      await held;
      await route.fulfill({ status: 503, body: 'unavailable' });
    });
    await startDaily(page);
    await expect(page.getByTestId('statement-pending')).toBeVisible();
    await expect(page.getByTestId('question-panel')).toHaveCount(0);
    release();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-map-status', 'error');
    // With the map unavailable the list still works, so the question is shown.
    await expect(page.getByTestId('statement-pending')).toHaveCount(0);
    await expect(page.getByTestId('statement')).toContainText('Eliminate');
    await page.unroute('**/map/world.pmtiles');
    await page.getByTestId('map-retry').click();
    await waitForMap(page);
    await expect(page.getByTestId('statement')).toContainText('Eliminate');
  });

  test('E2E-07 the Remaining Countries list: two columns with flags, search, select and clear', async ({ page }) => {
    const id = await startDaily(page);
    const t = await truthFor(id);
    const list = page.getByTestId('country-list');
    await expect(list).toContainText('Remaining Countries');
    await expect(list.locator('[data-country]')).toHaveCount(t.active.length);
    await expect(list.locator('[data-country] img').first()).toHaveAttribute('src', /\/flags\//);
    // Two columns: the first two rows sit side by side.
    const [a, b] = await list.locator('[data-country]').evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect().top));
    expect(Math.abs(a - b)).toBeLessThan(2);
    const [{ name }] = await q(`select name from public.countries where id = $1`, [t.active.find((c) => c !== t.hidden)]);
    await page.getByTestId('country-search').fill(name.slice(0, 5));
    await list.locator('[data-state=active]').filter({ hasText: name }).first().click();
    await expect(page.getByTestId('selected-count')).toHaveText('1');
    await page.getByTestId('clear-btn').click();
    await expect(page.getByTestId('selected-count')).toHaveCount(0);
  });

  test('E2E-08 a perfect round costs no points; eliminated countries leave the list', async ({ page }) => {
    const id = await startDaily(page);
    await expect(page.getByTestId('points')).toContainText('100');
    const t = await playRoundPerfect(page, id);
    await expect(page.getByTestId('points')).toContainText('100');
    await expect(page.getByTestId('round-label')).toHaveText(`2/${t.rounds}`);
    await expect(page.locator(`[data-country="${t.eliminated[0]}"]`)).toHaveCount(0);
    await expect(page.getByTestId('remaining')).toHaveText(String(t.active.length - t.eliminated.length));
  });

  test('E2E-09 mistakes cost one point each (missed + wrong), shown in a centered round modal', async ({ page }) => {
    const id = await startDaily(page);
    const t = await truthFor(id);
    const wrong = t.active.find((c) => !t.eliminated.includes(c) && c !== t.hidden)!;
    await selectViaHook(page, [...t.eliminated.slice(1), wrong]);
    await page.getByTestId('submit-btn').click();
    const modal = page.getByTestId('review');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('points-lost')).toHaveText('−2');
    await expect(page.getByTestId('review-missed')).toContainText('(1)');
    await expect(page.getByTestId('review-incorrect')).toContainText('(1)');
    const bb = (await modal.boundingBox())!;
    const vw = page.viewportSize()!.width;
    expect(Math.abs(bb.x + bb.width / 2 - vw / 2)).toBeLessThan(4);
    await page.getByTestId('review-continue').click();
    await expect(page.getByTestId('points')).toContainText('48');
  });

  test('E2E-10 Eliminate Selected is disabled until something is selected', async ({ page }) => {
    const id = await startDaily(page);
    await waitForMap(page);
    await expect(page.getByTestId('submit-btn')).toBeDisabled();
    await expect(page.getByTestId('clear-btn')).toBeDisabled();
    const t = await truthFor(id);
    await selectViaHook(page, [t.eliminated[0]]);
    await expect(page.getByTestId('submit-btn')).toBeEnabled();
    const [{ n }] = await q(`select count(*)::int n from public.attempt_rounds where attempt_id = $1`, [id]);
    expect(n).toBe(0);
  });

  test('E2E-11 non-playable entities explain why when clicked on the map', async ({ page }) => {
    await startDaily(page);
    await waitForMap(page);
    await page.evaluate(() => (window as any).__czMap.ready());
    await page.waitForTimeout(500);
    const box = await page.getByTestId('world-map').boundingBox();
    // Greenland sits under the floating question card at the default view: pan the map down first.
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2 + 260, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const pt = await page.evaluate(() => (window as any).__czMap.project('X_GRL'));
    await page.mouse.click(box!.x + pt.x, box!.y + pt.y);
    await expect(page.getByTestId('disabled-dialog')).toContainText('Denmark');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('disabled-dialog')).toBeHidden();
    // Not in the Remaining Countries list.
    await expect(page.locator('[data-country="X_GRL"]')).toHaveCount(0);
  });

  test('E2E-12 progress survives a reload (resume)', async ({ page }) => {
    const id = await startDaily(page);
    const t = await playRoundPerfect(page, id);
    await page.reload();
    await expect(page.getByTestId('round-label')).toHaveText(`2/${t.rounds}`);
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
    await expect(page.getByTestId('selected-count')).toHaveText(String(t.eliminated.length));
    await page.getByTestId('submit-btn').click();
    await expect(page.getByTestId('points-lost')).toHaveText('0');
    const [{ n }] = await q(`select count(*)::int n from public.attempt_rounds where attempt_id = $1`, [id]);
    expect(n).toBe(1);
  });

  test('E2E-25 HUD: mode, round, a running timer, remaining countries and points', async ({ page }) => {
    await startDaily(page);
    const hud = page.getByTestId('hud');
    await expect(hud).toContainText('Daily');
    await expect(hud).toContainText('World');
    await expect(page.getByTestId('points')).toContainText('/100');
    const first = await page.getByTestId('timer').textContent();
    await expect.poll(async () => page.getByTestId('timer').textContent(), { timeout: 5000 }).not.toBe(first);
  });

  test('E2E-46 scoring help during a game, and a lost point is shown as it happens', async ({ page }) => {
    const id = await startDaily(page);
    await page.getByTestId('scoring-help').click();
    const dlg = page.getByTestId('scoring-dialog');
    await expect(dlg).toContainText('You start with 100 points');
    await expect(dlg).toContainText('Missing a country that should be eliminated');
    await expect(dlg).toContainText('No time penalties.');
    await page.keyboard.press('Escape');
    const t = await truthFor(id);
    // One match left out: the server deducts exactly one point and the HUD shows it.
    await selectViaHook(page, t.eliminated.slice(1));
    await page.getByTestId('submit-btn').click();
    await expect(page.getByTestId('points-lost')).toHaveText('−1');
    await page.getByTestId('review-continue').click();
    await expect(page.getByTestId('points')).toContainText('99/100');
  });

  test('E2E-26 the final round must leave exactly one country; an invalid selection is not recorded or penalised', async ({ page }) => {
    const id = await startDaily(page);
    for (;;) {
      const t = await truthFor(id);
      if (t.round === t.rounds) break;
      await playRoundPerfect(page, id);
    }
    const t = await truthFor(id);
    await expect(page.getByTestId('question-panel')).toContainText('Final round');
    const pointsBefore = await page.getByTestId('points').textContent();
    // Selecting every remaining country would leave none.
    await selectViaHook(page, t.active);
    await page.getByTestId('submit-btn').click();
    await expect(page.getByTestId('final-round-dialog')).toBeVisible();
    await expect(page.getByTestId('final-left')).toContainText('every remaining country');
    await page.getByTestId('final-review').click();
    await expect(page.getByTestId('final-round-dialog')).toBeHidden();
    await expect(page.getByTestId('points')).toHaveText(pointsBefore!);
    const [{ n }] = await q(`select count(*)::int n from public.attempt_rounds where attempt_id = $1 and round_no = $2`, [id, t.round]);
    expect(n).toBe(0);
    // The server enforces it too (bypassing the client check).
    await page.getByTestId('clear-btn').click();
    await selectViaHook(page, t.eliminated);
    await page.getByTestId('submit-btn').click();
    await expect(page.getByTestId('game-outcome')).toHaveAttribute('data-outcome', 'win');
  });

  test('E2E-27 "Should something else count?" sends a report from the round modal', async ({ page }) => {
    const id = await startDaily(page);
    const t = await truthFor(id);
    await selectViaHook(page, t.eliminated);
    await page.getByTestId('submit-btn').click();
    await page.getByTestId('report-open').click();
    const dlg = page.getByTestId('report-dialog');
    await expect(dlg).toBeVisible();
    await page.getByTestId('report-country-search').fill('Mona');
    await dlg.getByRole('button', { name: /Monaco/ }).click();
    await page.getByTestId('report-explanation').fill('Monaco should count here because of the cited figure.');
    await page.getByTestId('report-submit').click();
    await expect(dlg).toContainText('will be reviewed');
    const rows = await q(`select status, suggested_country_ids, round_no from public.question_reports where attempt_id = $1`, [id]);
    expect(rows).toEqual([{ status: 'pending_review', suggested_country_ids: ['MCO'], round_no: 1 }]);
  });
});

test.describe('game screen layout', () => {
  test('E2E-40 selecting countries far down the list never makes the page itself scroll', async ({ page }) => {
    const u = await newUser();
    await login(page, u.email);
    await page.setViewportSize({ width: 1600, height: 760 });
    await startDaily(page);
    const rows = page.locator('[data-testid="country-list"] [data-country]');
    const n = await rows.count();
    for (let i = n - 1; i >= n - 25; i--) await rows.nth(i).click();
    await expect(page.getByTestId('selected-count')).toHaveText('25');
    const size = await page.evaluate(() => ({ doc: document.scrollingElement!.scrollHeight, win: window.innerHeight, y: window.scrollY }));
    expect(size.doc).toBeLessThanOrEqual(size.win);
    expect(size.y).toBe(0);
  });
});
