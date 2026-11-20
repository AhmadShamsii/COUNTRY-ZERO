import { test, expect } from '@playwright/test';
import { API, ANON_KEY, PASSWORD, login, newUser, makeAdmin, q } from './helpers';

test('E2E-21 players cannot open the admin area (UI guard) and admin RPCs refuse them', async ({ page }) => {
  const u = await newUser();
  await login(page, u.email);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/$/);
  // Direct API call with the player's own token: the database must refuse it.
  const tok = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email: u.email, password: PASSWORD }),
  }).then((r) => r.json());
  const res = await fetch(`${API}/rest/v1/rpc/admin_dashboard`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json' },
    body: '{}',
  });
  const status = { status: res.status, body: await res.text() };
  expect(status.status).toBeGreaterThanOrEqual(400);
  expect(status.body).toMatch(/forbidden/);
});

test('E2E-22 admin: create a question, preview its answer set, and generate a challenge preview', async ({ page }) => {
  const u = await newUser();
  await makeAdmin(u.id);
  await login(page, u.email);
  await page.goto('/admin');
  await expect(page.getByTestId('admin')).toContainText('Published questions');
  await page.goto('/admin/questions/new/manual');
  await page.getByTestId('q-statement').fill('Eliminate countries with a population greater than 50 million.');
  await page.getByLabel('Value', { exact: true }).fill('50000000');
  await page.getByRole('button', { name: 'Preview answer set' }).click();
  await expect(page.getByTestId('q-preview')).toContainText('matching');
  const matching = Number((await page.getByTestId('q-preview').locator('strong').first().textContent()) ?? '0');
  const [{ n }] = await q(`select count(*)::int n from public.country_facts f join public.countries c on c.id = f.country_id where c.playable and f.attribute_id = 'population' and f.value_num > 50000000`);
  expect(matching).toBe(n);
  await page.getByTestId('q-save').click();
  await expect(page).toHaveURL(/\/admin\/questions\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('status')).toContainText('Saved');

  await page.goto('/admin/generator');
  await page.getByTestId('gen-run').click();
  await expect(page.getByTestId('gen-preview')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('gen-preview')).toContainText('Hidden:');
});
