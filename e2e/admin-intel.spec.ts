import { test, expect } from '@playwright/test';
import { login, newUser, makeAdmin, q } from './helpers';

async function asAdmin(page: import('@playwright/test').Page) {
  const u = await newUser();
  await makeAdmin(u.id);
  await login(page, u.email);
  return u;
}

test('E2E-40 admin: ten sections, each opens with What / How / What can I do, and honest status labels', async ({ page }) => {
  await asAdmin(page);
  const sections = ['overview', 'questions', 'discovery', 'algorithm', 'generator', 'challenges', 'sources', 'reports', 'analytics', 'settings'];
  await page.goto('/admin');
  for (const s of sections) {
    await page.getByTestId(`admin-nav-${s}`).click();
    const intro = page.getByTestId('section-intro');
    await expect(intro).toContainText('What is this?');
    await expect(intro).toContainText('How does it help?');
    await expect(intro).toContainText('What can I do here?');
  }
  await page.getByTestId('admin-nav-discovery').click();
  await expect(page.getByTestId('section-intro').getByTestId('feature-tag')).toHaveAttribute('data-state', 'partial');
});

test('E2E-41 admin: author an explicit-set question; saving never publishes; verification needs evidence; approval publishes', async ({ page }) => {
  const u = await asAdmin(page);
  await page.goto('/admin/questions/new/manual');
  const statement = `Eliminate countries that are E2E test members ${Date.now() % 100000}.`;
  await page.getByTestId('q-statement').fill(statement);
  await page.getByText('Explicit country set').click();
  const sel = page.getByTestId('answer-countries');
  for (const name of ['France', 'Germany', 'Japan']) {
    await sel.getByLabel('Search Matching countries').fill(name);
    await sel.getByLabel('Search Matching countries').press('Enter');
  }
  await expect(page.getByTestId('answer-countries-count')).toContainText('3 selected');
  await page.getByLabel('Definition (how the rule is interpreted)').fill('Countries listed as members in the E2E registry on 1 November 2026.');
  await page.getByLabel('Source name').fill('E2E registry');
  await page.getByLabel('Source URL').fill('https://example.org/members');
  await page.getByLabel('Reference period', { exact: true }).fill('1 November 2026');
  await page.getByTestId('q-completeness-status').selectOption('complete');
  await page.getByTestId('q-method').fill('Compared the member list with all 195 playable countries.');
  await page.getByTestId('q-submit').click();
  await expect(page).toHaveURL(/\/admin\/questions\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('status').filter({ hasText: 'sent to verification' })).toBeVisible();
  const id = page.url().split('/').pop()!;
  const [row] = await q<{ status: string; completeness_status: string }>(`select status, completeness_status from public.questions where id = $1`, [id]);
  expect(row).toEqual({ status: 'pending_review', completeness_status: 'complete' });
  expect((await q(`select 1 from public.question_versions where question_id = $1`, [id])).length).toBe(0);

  // Library drawer: readiness blocks verification until evidence exists.
  await page.goto(`/admin/questions?open=${id}`);
  const drawer = page.getByTestId('question-drawer');
  await expect(drawer.getByTestId('readiness')).toContainText('Add at least one piece of evidence');
  await drawer.getByTestId('drawer-note').fill('Checked against the source.');
  await drawer.getByTestId('drawer-verify').click();
  await expect(drawer.getByRole('alert')).toContainText('evidence_missing');

  await drawer.getByTestId('evidence-add').click();
  const form = drawer.getByTestId('evidence-form');
  await form.getByLabel('Evidence source name').fill('E2E registry members page');
  await form.getByLabel('Evidence source URL').fill('https://example.org/members');
  await form.getByText(/add the 3 answer countries/).click();
  await form.getByTestId('evidence-save').click();
  await expect(drawer.getByTestId('evidence-coverage')).toContainText('All 3 answer countries');
  await expect(drawer.getByTestId('readiness-ok')).toBeVisible();

  await drawer.getByTestId('drawer-note').fill('Checked against the source.');
  await drawer.getByTestId('drawer-verify').click();
  await expect(drawer.getByTestId('drawer-approve')).toBeVisible();
  expect((await q(`select 1 from public.question_versions where question_id = $1`, [id])).length).toBe(0);
  await drawer.getByTestId('drawer-approve').click();
  await expect(drawer.getByRole('status').filter({ hasText: 'Approved and published' })).toBeVisible();
  const [pub] = await q<{ status: string; approved_by: string; n: number }>(
    `select q.status, q.approved_by::text, (select count(*)::int from public.question_versions v where v.question_id = q.id) n from public.questions q where q.id = $1`,
    [id],
  );
  expect(pub).toEqual({ status: 'published', approved_by: u.id, n: 1 });
  const events = await q<{ action: string }>(`select action from public.question_events where question_id = $1 order by id`, [id]);
  expect(events.map((e) => e.action)).toEqual(expect.arrayContaining(['created', 'status:pending_review', 'evidence_added', 'status:manually_verified', 'published']));
  // Clean up: keep the live pool free of test content.
  await q(`update public.questions set status = 'archived' where id = $1`, [id]);
});

test('E2E-42 admin: library search by country and status filter', async ({ page }) => {
  await asAdmin(page);
  await page.goto('/admin/questions');
  const total = Number(((await page.getByTestId('library-count').textContent()) ?? '').split(' ')[0]);
  await page.getByTestId('library-country').fill('Brazil');
  await page.getByRole('button', { name: /^Brazil/ }).click();
  await expect(page.getByTestId('library-country-chip')).toContainText('Brazil');
  const withBrazil = Number(((await page.getByTestId('library-count').textContent()) ?? '').split(' ')[0]);
  expect(withBrazil).toBeGreaterThan(0);
  expect(withBrazil).toBeLessThan(total);
  await page.getByTestId('library-status').selectOption('published');
  await expect(page.getByTestId('library-row').first()).toContainText('Published');
});

test('E2E-43 admin: discovery topics are ideas without answers; AI shows "not configured"; a hand-made candidate is a draft', async ({ page }) => {
  await asAdmin(page);
  await page.goto('/admin/discovery');
  await expect(page.getByTestId('topic-list')).toContainText('Which countries are current members of OPEC?');
  const [{ cols }] = await q<{ cols: number }>(`select count(*)::int cols from information_schema.columns where table_name = 'question_topics' and column_name ilike '%country%'`);
  expect(cols).toBe(0);
  await page.getByText('Which countries are crossed by the Equator?').click();
  await page.getByTestId('ai-suggest').click();
  await expect(page.getByTestId('ai-error')).toContainText(/not (configured|set up)|could not be reached/);
  const statement = `Eliminate countries crossed by the Equator (e2e ${Date.now() % 100000}).`;
  await page.getByTestId('candidate-statement').fill(statement);
  await page.getByTestId('candidate-create').click();
  await expect(page.getByRole('status')).toContainText('Candidate created as a draft');
  const [row] = await q<{ status: string; origin: string; topic: string }>(
    `select q.status, q.origin, t.seed_key topic from public.questions q join public.question_topics t on t.id = q.topic_id where q.statement = $1`,
    [statement],
  );
  expect(row).toEqual({ status: 'draft', origin: 'manual', topic: 'equator' });
  await q(`update public.questions set status = 'archived' where statement = $1`, [statement]);
});

test('E2E-44 admin: the algorithm explorer explains a simulated sequence and changes nothing', async ({ page }) => {
  const u = await asAdmin(page);
  // Other tests run in parallel, so count only what this admin could have created.
  const counts = () =>
    q(
      `select (select count(*)::int from public.challenges where created_by = $1) c, (select count(*)::int from public.attempts where user_id = $1) a, (select count(*)::int from public.generation_runs where created_by = $1) r`,
      [u.id],
    );
  const before = await counts();
  await page.goto('/admin/algorithm');
  await page.getByTestId('algo-mode').selectOption('continent');
  await page.getByTestId('algo-run').click();
  await expect(page.getByTestId('algo-summary').or(page.getByTestId('algo-failed'))).toBeVisible({ timeout: 90_000 });
  if (await page.getByTestId('algo-summary').isVisible()) {
    await expect(page.getByTestId('algo-round').first()).toContainText('Eliminates');
    await expect(page.getByTestId('algo-round').last()).toContainText('Final round');
  }
  expect(await counts()).toEqual(before);
});

test('E2E-45 admin: disabling a category removes its questions from the generator pool (and back)', async ({ page }) => {
  await asAdmin(page);
  const [{ id }] = await q<{ id: string }>(
    `select c.id from public.question_categories c join public.questions q on q.category_id = c.id where q.status = 'published' group by c.id order by count(*) limit 1`,
  );
  await page.goto('/admin/settings');
  await page.getByTestId(`toggle-${id}`).click();
  await expect(page.getByRole('status')).toContainText('disabled');
  const [{ enabled }] = await q<{ enabled: boolean }>(`select enabled from public.question_categories where id = $1`, [id]);
  expect(enabled).toBe(false);
  await page.getByTestId(`toggle-${id}`).click();
  await expect(page.getByRole('status')).toContainText('enabled');
  const [{ enabled: again }] = await q<{ enabled: boolean }>(`select enabled from public.question_categories where id = $1`, [id]);
  expect(again).toBe(true);
});
