import { expect, test } from '@playwright/test';
import { login, newUser, q } from './helpers';

const shots = process.env.ACH_SHOTS;
// These specs test the badge popup, so they start without the flag that hides it in other specs.
test.use({ storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:4173', localStorage: [{ name: 'cz.tutorial', value: 'skipped' }] }] } });

test('E2E-ACH-01 unlock popups queue one at a time, can be skipped, and badges show on the profile', async ({ page }) => {
  const u = await newUser({ name: 'Badge Hunter' });
  // Unlocks are normally granted by the server when a game finishes; here they are seeded directly.
  await q(
    `insert into public.player_achievements (user_id, achievement_id, unlocked_at) values ($1, 'first_victory', now() - interval '2 seconds'), ($1, 'world_first', now() - interval '1 second'), ($1, 'perfect_survivor', now())`,
    [u.id],
  );
  await login(page, u.email);
  const popup = page.getByTestId('achievement-popup');
  await expect(popup).toBeVisible();
  await expect(page.getByTestId('achievement-name')).toHaveText('First Victory');
  await expect(page.getByTestId('achievement-rarity')).toHaveText('Common');
  if (shots) {
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${shots}/popup.png` });
  }
  await page.getByTestId('achievement-next').click();
  await expect(page.getByTestId('achievement-name')).toHaveText('First World Victory');
  await page.getByTestId('achievement-skip-all').click();
  await expect(popup).toHaveCount(0);
  await expect.poll(async () => (await q(`select count(*)::int n from public.player_achievements where user_id = $1 and seen_at is null`, [u.id]))[0].n).toBe(0);

  await page.goto('/profile');
  await expect(page.getByTestId('profile-name')).toHaveText('Badge Hunter');
  await expect(page.getByTestId('badge-first_victory')).toHaveAttribute('data-unlocked', '1');
  await expect(page.getByTestId('badge-wins_100')).toHaveCount(0); // only earned badges are listed
  await expect(page.getByTestId('region-asia')).toBeVisible();
  await page.getByTestId('badge-world_first').click();
  await expect(page.getByTestId('badge-unlocked-at')).toBeVisible();
  await page.getByTestId('badge-feature').click();
  await expect(page.getByTestId('profile-featured')).toContainText('First World Victory');
  await expect.poll(async () => (await q(`select featured_achievement f from public.profiles where user_id = $1`, [u.id]))[0].f).toBe('world_first');
  // Country replaces the timezone field; the timezone itself is left unchanged.
  await expect(page.locator('#pf-tz')).toHaveCount(0);
  await page.getByTestId('profile-country-select').selectOption('PAK');
  await page.getByTestId('profile-form').getByRole('button').click();
  await expect(page.getByTestId('profile-country')).toContainText('Pakistan');
  await expect.poll(async () => (await q(`select country, timezone from public.profiles where user_id = $1`, [u.id]))[0]).toEqual({ country: 'PAK', timezone: 'UTC' });
  if (shots) await page.screenshot({ path: `${shots}/profile.png`, fullPage: true });
  // Popups stay quiet once seen.
  await page.reload();
  await expect(page.getByTestId('profile-name')).toBeVisible();
  await expect(popup).toHaveCount(0);
});

test('E2E-LB-01 another player profile opens read-only without private details', async ({ page }) => {
  const owner = await newUser({ name: 'Public Pat' });
  await q(`update public.profiles set country = 'PAK' where user_id = $1`, [owner.id]);
  await q(`insert into public.player_achievements (user_id, achievement_id, seen_at) values ($1, 'first_victory', now())`, [owner.id]);
  const [{ public_id }] = await q(`select public_id from public.profiles where user_id = $1`, [owner.id]);
  const viewer = await newUser({ name: 'Viewer Vic' });
  await login(page, viewer.email);
  await page.goto(`/player/${public_id}`);
  await expect(page.getByTestId('player-name')).toHaveText('Public Pat');
  await expect(page.getByTestId('player-page')).toContainText('Pakistan');
  await expect(page.getByTestId('player-badges')).toContainText('First Victory');
  await expect(page.getByTestId('player-page')).not.toContainText(owner.email);
  await expect(page.locator('#pf-name')).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/player.png`, fullPage: true });
});

test('E2E-AV-01 the profile avatar opens a picker and the choice shows everywhere', async ({ page }) => {
  const u = await newUser({ name: 'Avatar Ava' });
  await login(page, u.email);
  await page.goto('/profile');
  const avatar = page.getByTestId('profile-avatar');
  await expect(avatar.locator('svg')).toHaveAttribute('data-avatar', 'explorer');
  await avatar.click();
  const picker = page.getByTestId('avatar-picker');
  await expect(picker.locator('[data-testid^="avatar-option-"]')).toHaveCount(20);
  if (shots) await page.screenshot({ path: `${shots}/avatar-picker.png` });
  await picker.getByTestId('avatar-option-volcano').click();
  await expect(picker).toHaveCount(0);
  await expect(avatar.locator('svg')).toHaveAttribute('data-avatar', 'volcano');
  await expect(page.getByTestId('account-menu').locator('svg[data-avatar]')).toHaveAttribute('data-avatar', 'volcano');
  const [{ avatar: saved }] = await q(`select avatar from public.profiles where user_id = $1`, [u.id]);
  expect(saved).toBe('volcano');
});
