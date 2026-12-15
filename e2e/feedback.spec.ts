import { test, expect } from '@playwright/test';
import { login, makeAdmin, newUser, q } from './helpers';

test('E2E-47 feedback is stored before success is shown; the admin inbox shows delivery status and can resolve it', async ({ page, browser }) => {
  const responses: string[] = [];
  page.on('response', async (r) => {
    if (r.url().includes('/rest/v1/') || r.url().includes('/functions/v1/')) responses.push(await r.text().catch(() => ''));
  });
  await page.goto('/');
  await page.getByTestId('lobby-menu-btn').click();
  await page.getByTestId('menu-feedback').click();
  const dlg = page.getByTestId('feedback-dialog');
  await dlg.getByTestId('feedback-category').selectOption('bug');
  const msg = `The map froze after round two (${Date.now()})`;
  await dlg.getByTestId('feedback-message').fill(msg);
  await dlg.getByTestId('feedback-email').fill('not an email');
  await page.waitForTimeout(1600); // a person takes longer than the spam threshold to type
  await dlg.getByTestId('feedback-submit').click();
  await expect(dlg.getByRole('alert')).toContainText('does not look right');
  await dlg.getByTestId('feedback-email').fill('player@example.com');
  await dlg.getByTestId('feedback-submit').click();
  // No email service in the local stack: the message is stored and the player is told delivery is pending.
  const result = dlg.getByTestId('feedback-result');
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute('data-state', /sent|stored/);
  const [row] = await q(`select category, reply_email, delivery_status from public.feedback where message = $1`, [msg]);
  expect(row).toEqual({ category: 'bug', reply_email: 'player@example.com', delivery_status: 'pending' });
  // Nothing the browser received names an inbox address.
  expect(responses.join('\n')).not.toMatch(/recipient|FEEDBACK_RECIPIENT/i);

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  const a = await newUser();
  await makeAdmin(a.id);
  await login(admin, a.email);
  await admin.goto('/admin/feedback');
  const item = admin.getByTestId('feedback-row').filter({ hasText: msg });
  await expect(item).toHaveAttribute('data-delivery', 'pending');
  await expect(item).toContainText('Waiting to send');
  await expect(item).toContainText('reply to player@example.com');
  await item.getByTestId('feedback-resolved').click();
  await admin.getByTestId('feedback-admin').getByRole('button', { name: 'All', exact: true }).click();
  await expect(admin.getByTestId('feedback-row').filter({ hasText: msg })).toHaveAttribute('data-review', 'resolved');
  await adminCtx.close();
});
