import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { login, newUser, makeAdmin, q } from './helpers';

async function asAdmin(page: Page) {
  const u = await newUser();
  await makeAdmin(u.id);
  await login(page, u.email);
  return u;
}

/**
 * Submits one researched question to the first initial part, exactly as research does. The source pages are put in
 * the page cache first (they stand in for the web), so the database's own source check reads them.
 */
async function research(category: string, opts: { nameAll?: boolean } = {}) {
  const tag = randomUUID().slice(0, 8);
  const [part] = await q<{ id: string }>(`select id from public.question_batches where kind = 'initial' and part = 1`);
  const ids = (await q<{ id: string; name: string }>(`select id, name from public.countries where playable order by md5(id || $1) limit 8`, [tag])).map((r) => r);
  const listed = opts.nameAll === false ? ids.slice(1) : ids;
  const page = `members of e2e register ${tag}: ${listed.map((c) => c.name.toLowerCase()).join(', ')}.`;
  for (const url of [`https://register.example.org/${tag}`, `https://independent.example.net/${tag}`]) {
    await q(
      `insert into public.source_page_cache (url, http_status, content_text) values ($1, 200, $2) on conflict (url) do update set content_text = excluded.content_text, http_status = 200, error = null, fetched_at = now()`,
      [url, page],
    );
  }
  const data = {
    statement: `E2E library question ${tag}: countries in register ${tag}`,
    category_id: category,
    difficulty: 2,
    definition: `A country counts if it is a member of e2e register ${tag}.`,
    inclusion_criteria: 'Full members on the reference date.',
    exclusion_criteria: 'Observers.',
    explicit_country_ids: ids.map((c) => c.id),
    topic_key: `e2e_${tag}`,
    reference_period: '2025',
    freshness_class: 'historical',
    answer_complete: true,
    source_name: 'E2E authority',
    source_organization: 'E2E authority',
    source_url: `https://register.example.org/${tag}`,
  };
  const evidence = [
    { source_name: 'E2E list', url: `https://register.example.org/${tag}`, source_type: 'international_organization', excerpt: `members of e2e register ${tag}`, country_ids: data.explicit_country_ids, stance: 'lists_all' },
    { source_name: 'Independent list', url: `https://independent.example.net/${tag}`, source_type: 'academic', excerpt: `members of e2e register ${tag}`, country_ids: data.explicit_country_ids, stance: 'lists_all' },
  ];
  const [r] = await q<{ r: { id: string; passed: boolean } }>(`select public.research_submit_question_v2($1, $2, $3) r`, [part.id, JSON.stringify(data), JSON.stringify(evidence)]);
  return { ...r.r, statement: data.statement, part: part.id };
}

test('ADM-LIB-01 library overview, batches and a verified question with its checks', async ({ page }) => {
  const good = await research('wildlife');
  expect(good.passed).toBe(true);
  await asAdmin(page);

  await page.goto('/admin/library');
  await expect(page.getByTestId('library-overview')).toBeVisible();
  await expect(page.getByTestId('initial-progress')).toContainText('of 600 verified');
  await expect(page.getByTestId('final-pools')).toBeVisible();
  await expect(page.getByTestId('category-chip')).toHaveCount(16);

  await page.goto('/admin/batches');
  await expect(page.getByTestId('initial-summary')).toBeVisible();
  // The first 600 are not published yet, so no new batch can start.
  await expect(page.getByTestId('generate-batch')).toBeDisabled();

  await page.goto(`/admin/library/questions?batch=${good.part}&category=wildlife`);
  await page.getByRole('link', { name: good.statement }).click();
  await expect(page.getByTestId('library-question')).toBeVisible();
  await expect(page.getByTestId('question-checks')).toContainText('All 16 pass');
  await expect(page.getByText('Checked: found').first()).toBeVisible();
});

test('ADM-LIB-02 a source that does not name every country fails, and the question can be discarded', async ({ page }) => {
  const bad = await research('history', { nameAll: false });
  expect(bad.passed).toBe(false);
  await asAdmin(page);

  await page.goto(`/admin/library/questions/${bad.id}`);
  await expect(page.getByTestId('question-checks')).not.toContainText('All 16 pass');
  await expect(page.getByText('Checked: not found').first()).toBeVisible();

  await page.getByTestId('question-actions').getByRole('button', { name: 'Discard' }).click();
  await page.getByLabel('Reason (optional)').fill('E2E: source does not list every country');
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Discarded. A replacement will be researched.')).toBeVisible();
  await expect(page.locator('[data-testid="library-question"]')).toContainText('Discarded');
  const [row] = await q<{ status: string }>(`select status::text from public.questions where id = $1`, [bad.id]);
  expect(row.status).toBe('discarded');
});

test('ADM-LIB-03 bulk status change and permanent delete', async ({ page }) => {
  const a = await research('food_agriculture');
  await asAdmin(page);
  const tag = a.statement.match(/question (\w+):/)![1];

  await page.goto(`/admin/library/questions?search=${tag}`);
  await expect(page.getByRole('link', { name: a.statement })).toBeVisible();
  await page.getByLabel('Select all on this page').check();
  await page.getByTestId('bulk-target').selectOption('rejected');
  await page.getByTestId('bulk-apply').click();
  await page.getByRole('dialog').getByLabel('Reason (required)').fill('E2E: too niche');
  await page.getByTestId('confirm-bulk-apply').click();
  await expect(page.getByText('1 question moved to reject.')).toBeVisible();
  let [row] = await q<{ status: string }>(`select status::text from public.questions where id = $1`, [a.id]);
  expect(row.status).toBe('rejected');

  await page.getByLabel('Select all on this page').check();
  await page.getByTestId('bulk-delete').click();
  await expect(page.getByTestId('confirm-bulk-delete')).toBeDisabled();
  await page.getByTestId('delete-confirm-word').fill('DELETE');
  await page.getByTestId('confirm-bulk-delete').click();
  await expect(page.getByText('1 question deleted permanently.')).toBeVisible();
  const left = await q(`select 1 from public.questions where id = $1`, [a.id]);
  expect(left).toHaveLength(0);
  [row] = await q<{ status: string }>(`select count(*)::text status from public.question_evidence where question_id = $1`, [a.id]);
  expect(row.status).toBe('0');
});
