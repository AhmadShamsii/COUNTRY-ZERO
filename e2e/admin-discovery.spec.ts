import { test, expect, type Page } from '@playwright/test';
import { login, newUser, makeAdmin, q } from './helpers';

async function asAdmin(page: Page) {
  const u = await newUser();
  await makeAdmin(u.id);
  await login(page, u.email);
  return u;
}

const cancelActiveJobs = () => q(`update public.discovery_jobs set status = 'cancelled' where status in ('queued', 'running', 'paused')`);


test('E2E-50 Add Question offers manual creation or research, and an unavailable research service is reported honestly', async ({ page }) => {
  await asAdmin(page);
  await page.goto('/admin/questions');
  await page.getByTestId('new-question').click();
  await expect(page).toHaveURL(/\/admin\/questions\/new$/);
  await expect(page.getByTestId('research-text')).toHaveAttribute('placeholder', 'Enter a question or topic you want to add...');
  await page.route('**/functions/v1/discovery-worker', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'ai_not_configured' }) }));
  await page.getByTestId('research-text').fill('Countries that hosted the Commonwealth Games');
  await page.getByTestId('research-run').click();
  await expect(page.getByRole('alert')).toContainText('Research is not set up yet');
  await page.getByTestId('add-manual').click();
  await expect(page).toHaveURL(/\/admin\/questions\/new\/manual$/);
  await expect(page.getByTestId('q-statement')).toBeVisible();
});

// E2E-51 (AI candidate review that published one question on its own) was retired: questions now go live only
// with their batch, after the database's own source check (see e2e/admin-library.spec.ts and DB-LIB2 tests).

test('E2E-52 discovery jobs: start a batch, pause, resume and cancel it; limits are shown', async ({ page }) => {
  await asAdmin(page);
  await cancelActiveJobs();
  await page.goto('/admin/discovery');
  await expect(page.getByTestId('discovery-limits')).toContainText('research items used');
  const prompt = `E2E sports hosting ${Date.now() % 100000}`;
  await page.getByTestId('job-prompt').fill(prompt);
  await page.getByTestId('job-size').fill('3');
  await page.getByTestId('job-create').click();
  const job = page.getByTestId('job-list').locator('li', { hasText: prompt }).first();
  await expect(job).toContainText('Batch of 3');
  await expect(job).toContainText('queued');
  await expect(job.getByTestId('job-items')).toContainText('Propose topics');
  await job.getByTestId('job-pause').click();
  await expect(job).toContainText('paused');
  await job.getByTestId('job-resume').click();
  await expect(job).toContainText('queued');
  await job.getByTestId('job-cancel').click();
  await expect(job).toContainText('cancelled');
  const [row] = await q(`select status, batch_size from public.discovery_jobs where prompt = $1`, [prompt]);
  expect(row).toMatchObject({ status: 'cancelled', batch_size: 3 });
});

test('E2E-53 overview: library stats by stage, group, freshness and source, with honest milestone progress', async ({ page }) => {
  await asAdmin(page);
  await page.goto('/admin');
  const stats = page.getByTestId('library-stats');
  await expect(stats).toBeVisible();
  const [{ n }] = await q<{ n: number }>(`select count(*)::int n from public.questions where status = 'published' and not is_fixture`);
  await expect(page.getByTestId('library-milestone')).toHaveText(`${n} of 500`);
  await expect(page.getByTestId('stats-stage')).toContainText('Ready for review');
  await expect(page.getByTestId('stats-freshness')).toContainText('Up to date');
  await page.getByTestId('stats-stage').getByRole('link', { name: 'Ready for review' }).click();
  await expect(page).toHaveURL(/stage=ready_for_review/);
  await expect(page.getByTestId('library-stage')).toHaveValue('ready_for_review');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin');
  await expect(page.getByTestId('stats-source')).toBeVisible();
  await stats.screenshot({ path: '/mnt/project-files/batch3/admin-library-stats.png' });
});
