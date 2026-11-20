import { test, expect, type Page } from '@playwright/test';
import { login, newUser, makeAdmin, q } from './helpers';

async function asAdmin(page: Page) {
  const u = await newUser();
  await makeAdmin(u.id);
  await login(page, u.email);
  return u;
}

const cancelActiveJobs = () => q(`update public.discovery_jobs set status = 'cancelled' where status in ('queued', 'running', 'paused')`);

/** Stores a researched candidate exactly as the worker would, after its server-side source check. */
async function storeResearched(adminId: string, tag: string) {
  const [job] = await q<{ id: string }>(
    `insert into public.discovery_jobs (kind, prompt, batch_size, items_total, created_by) values ('single', $1, 1, 1, $2) returning id`,
    [`E2E research ${tag}`, adminId],
  );
  const [item] = await q<{ id: string }>(`insert into public.discovery_job_items (job_id, kind, topic, status, attempts) values ($1, 'research', $2, 'running', 1) returning id`, [
    job.id,
    `E2E research ${tag}`,
  ]);
  const payload = {
    kind: 'evidence_set',
    statement: `Eliminate founding members of the E2E Union ${tag}.`,
    definition: 'Countries that signed the founding treaty.',
    inclusion_criteria: 'Founding signatories.',
    exclusion_criteria: 'Later members.',
    temporal_scope: 'ever',
    reference_period: '1951',
    category_group: 'organizations_alliances',
    difficulty: 3,
    source_name: 'E2E Union',
    source_url: 'https://example.org/members',
    verified_country_ids: ['FRA', 'ITA'],
    unverified_country_ids: ['DEU'],
    evidence: [
      { source_name: 'E2E Union', url: 'https://example.org/members', source_type: 'international_organization', excerpt: 'France joined in 1951.', country_ids: ['FRA'], check: 'found' },
      { source_name: 'E2E Union', url: 'https://example.org/members', source_type: 'international_organization', excerpt: 'Italy joined in 1951.', country_ids: ['ITA'], check: 'found' },
    ],
    ai: { model: 'scripted', ambiguities: ['West Germany vs Germany'], unresolved: [], sources_checked: [{ url: 'https://example.org/members', status: 'ok', http: 200 }] },
  };
  const [{ id }] = await q<{ id: string }>(`select public.discovery_store_candidate($1, $2) id`, [item.id, payload]);
  await q(`select public.discovery_complete_item($1, true, null, false, $2, null)`, [item.id, id]);
  return { jobId: job.id, questionId: id, statement: payload.statement };
}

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

test('E2E-51 research review: AI-found answers are labelled, uncertain countries must be decided, approval needs the check', async ({ page }) => {
  const u = await asAdmin(page);
  await cancelActiveJobs();
  const tag = String(Date.now() % 1_000_000);
  const c = await storeResearched(u.id, tag);
  await page.goto(`/admin/questions/review/${c.questionId}`);
  await expect(page.getByTestId('review-statement')).toHaveText(c.statement);
  await expect(page.getByTestId('research-review')).toContainText('Answers proposed by AI: check them');
  await expect(page.getByTestId('review-approve')).toBeDisabled();
  await page.getByTestId('review-confirm').check();
  await expect(page.getByTestId('review-approve')).toBeDisabled(); // Germany still needs a decision
  await page.getByTestId('keep-DEU').click();
  await expect(page.getByTestId('review-uncertain')).toHaveCount(0);
  await page.getByTestId('review-approve').click();
  await expect(page.getByRole('status')).toContainText(/published/i);
  const [row] = await q(`select status, explicit_country_ids, uncertain_country_ids from public.questions where id = $1`, [c.questionId]);
  expect(row.status).toBe('published');
  expect([...row.explicit_country_ids].sort()).toEqual(['DEU', 'FRA', 'ITA']);
  expect(row.uncertain_country_ids).toEqual([]);
});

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
