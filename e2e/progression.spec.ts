import { test, expect } from '@playwright/test';
import { login, newUser, startDaily, truthFor, playToWin, q, selectViaHook } from './helpers';

test('E2E-14 winning reveals the hidden country, unlocks the next challenge and appears on the leaderboard', async ({ page }) => {
  const u = await newUser({ name: 'Winner E2E' });
  await login(page, u.email);
  const id = await startDaily(page);
  const t = await truthFor(id);
  await playToWin(page, id);
  await expect(page.getByTestId('result-title')).toHaveText('You found it!');
  await expect(page.getByTestId('final-score')).toHaveText('50/50');
  const [{ name }] = await q(`select name from public.countries where id = $1`, [t.hidden]);
  await expect(page.getByTestId('hidden-country')).toContainText(name);
  await expect(page.getByTestId('play-another')).toContainText('Challenge 2');
  // Expandable round details with labelled counts (no bare symbols).
  await page.getByTestId('round-1').getByRole('button').first().click();
  await expect(page.getByTestId('round-1')).toContainText('correct');
  await expect(page.getByTestId('round-1')).toContainText('0 missed');
  await expect(page.getByTestId('round-1')).toContainText('0 wrong');
  await page.goto('/');
  await expect(page.getByTestId('slot-1')).toContainText('Won');
  await expect(page.getByTestId('slot-2')).toContainText('Ready');
  await expect(page.getByTestId('slot-3')).toHaveAttribute('data-status', 'locked');
  await page.goto('/leaderboard');
  await expect(page.getByTestId('leaderboard')).toContainText('Winner E2E');
});

test('E2E-15 the hidden country never reaches the browser before a win', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  const bodies: string[] = [];
  page.on('response', async (r) => {
    if (r.url().includes('/rest/v1/')) bodies.push(await r.text().catch(() => ''));
  });
  const id = await startDaily(page);
  const t = await truthFor(id);
  await selectViaHook(page, t.eliminated);
  await page.getByTestId('submit-btn').click();
  await expect(page.getByTestId('review')).toBeVisible();
  const joined = bodies.join('\n');
  expect(joined).toMatch(/"hidden_country_id":\s*null/);
  expect(joined).not.toMatch(new RegExp(`"hidden_country_id":\\s*"${t.hidden}"`));
  // Future rounds' answers are not sent either: round 2's eliminated set must not appear as a whole.
  const [r2] = await q(`select eliminated_ids from public.challenge_rounds where challenge_id = $1 and round_no = 2`, [t.challengeId]);
  expect(joined).not.toContain(JSON.stringify(r2.eliminated_ids));
});

test('E2E-16 losing ends the game, reveals the country only after the end, and starts a cooldown', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  const id = await startDaily(page);
  // Test fixture: shrink the remaining budget so one bad round ends the game.
  await q(`update public.attempts set mistakes_remaining = 2 where id = $1`, [id]);
  await page.reload();
  await expect(page.getByTestId('points')).toContainText('2/50');
  const t = await truthFor(id);
  // One wrong pick and every match missed: far more than 2 points.
  await selectViaHook(page, [t.active.find((c) => !t.eliminated.includes(c) && c !== t.hidden)!]);
  await page.getByTestId('submit-btn').click();
  // The game ends straight on the end-of-game screen (no ordinary round modal).
  await expect(page.getByTestId('game-outcome')).toHaveAttribute('data-outcome', 'loss');
  await expect(page.getByTestId('review')).toHaveCount(0);
  await page.getByTestId('outcome-details').click();
  await page.waitForURL(/\/results\//);
  await expect(page.getByTestId('result-title')).toHaveText('Out of points');
  // Once the attempt is over, the hidden country is revealed (it never reaches the browser before).
  const [{ name }] = await q(`select name from public.countries where id = $1`, [t.hidden]);
  await expect(page.getByTestId('hidden-country')).toContainText(name);
  await expect(page.getByTestId('cooldown-note')).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('cooldown')).toBeVisible();
  await expect(page.getByTestId('countdown')).toHaveText(/^1[01]:|^12:00/);
  await expect(page.getByTestId('play-daily')).toBeDisabled();
  // Challenge 2 stays locked after the loss; Continents stays playable.
  await expect(page.getByTestId('slot-2')).toHaveAttribute('data-status', 'locked');
  await page.getByTestId('play-continents').click();
  await page.getByTestId('continent-europe').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toContainText('Europe');
});

test('E2E-17 archive modal: calendar shows recoverable days and a past challenge can be started as recovery', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  await page.getByTestId('open-archive').click();
  const dlg = page.getByTestId('archive-dialog');
  await expect(dlg.getByTestId('calendar')).toBeVisible();
  const [{ d }] = await q(`select ((now() at time zone 'UTC')::date - 2)::text as d`);
  if (!(await dlg.getByTestId(`day-${d}`).count())) await dlg.getByRole('button', { name: 'Previous month' }).click();
  await expect(dlg.getByTestId(`day-${d}`)).toHaveAttribute('data-status', 'available');
  await dlg.getByTestId(`day-${d}`).click();
  await expect(dlg.getByTestId('day-detail')).toBeVisible();
  await expect(dlg.getByTestId('day-slot-2')).toContainText('Win the previous challenge first');
  await dlg.getByTestId('day-back').click();
  await expect(dlg.getByTestId('calendar')).toBeVisible();
  await dlg.getByTestId(`day-${d}`).click();
  await dlg.getByTestId('start-1').click();
  await page.waitForURL(/\/play\//);
  await expect(page.getByTestId('hud')).toContainText('Archive recovery');
});

test('E2E-18 expired dates are view-only', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  const [{ d }] = await q(`select ((now() at time zone 'UTC')::date - 8)::text as d`);
  await page.goto(`/archive/${d}`);
  await expect(page.getByTestId('day-slot-1')).toContainText('Older than seven days');
  await expect(page.getByTestId('start-1')).toHaveCount(0);
});
