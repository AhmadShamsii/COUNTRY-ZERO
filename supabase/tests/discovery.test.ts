/**
 * Discovery jobs and researched candidates (migration 13), driven through the same processItem code as the
 * discovery-worker Edge Function, with a scripted AI and scripted web pages.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUser, expectError, makeAdmin, pool, rpc, sql } from './helpers';
import { processItem, type AiPlan, type JobItem, type JobStore, type Researcher } from '../functions/_shared/research';

afterAll(() => pool.end());
// Jobs left over from an interrupted earlier run would count against the active-job limit.
beforeAll(() => sql(`update public.discovery_jobs set status = 'cancelled' where status in ('queued', 'running', 'paused')`));

const store: JobStore = {
  async job(id) {
    return (await sql(`select category_group, batch_size from public.discovery_jobs where id = $1`, [id]))[0];
  },
  async existingStatements() {
    return (await sql(`select statement from public.questions limit 50`)).map((r) => r.statement);
  },
  async storeCandidate(itemId, payload) {
    return (await sql(`select public.discovery_store_candidate($1, $2) id`, [itemId, payload]))[0].id;
  },
  async complete(itemId, r) {
    return (await sql(`select public.discovery_complete_item($1, $2, $3, $4, $5, $6) s`, [itemId, r.ok, r.error ?? null, !!r.permanent, r.questionId ?? null, r.newTopics ?? null]))[0].s;
  },
};
const claim = async (jobId: number, limit = 5) =>
  (await sql<JobItem>(`select id::int, job_id::int, kind, topic from public.discovery_claim_items($1, $2)`, [limit, jobId])) as JobItem[];
const ctx = async () => ({
  registry: await sql(`select id, name, aliases, playable from public.countries`),
  attributes: await sql(`select id, label, value_type, unit, reference_period from public.fact_attributes`),
  groups: (await sql(`select id from public.question_category_groups`)).map((g) => g.id),
});
const PAGE = '<p>Members: France joined in 1951.</p><p>Germany joined in 1951 as a founder.</p>';
const fetchFn = (async (url: string) =>
  url.endsWith('/members') ? new Response(PAGE, { status: 200, headers: { 'content-type': 'text/html' } }) : new Response('', { status: 404 })) as unknown as typeof fetch;
const evidencePlan: AiPlan = {
  kind: 'evidence_set',
  statement: 'Eliminate founding members of the Example Union.',
  definition: 'Countries that signed the founding treaty.',
  inclusion_criteria: 'Founding signatories.',
  exclusion_criteria: 'Later members.',
  temporal_scope: 'ever',
  reference_period: '1951',
  category_group: 'organizations_alliances',
  difficulty: 3,
  countries: [
    { name: 'France', source_url: 'https://example.org/members', excerpt: 'France joined in 1951.' },
    { name: 'Germany', source_url: 'https://example.org/members', excerpt: 'Germany joined in 1951 as a founder.' },
    { name: 'Italy', source_url: 'https://example.org/members', excerpt: 'Italy joined in 1951.' },
  ],
  sources: [{ name: 'Example Union', url: 'https://example.org/members', source_type: 'international_organization' }],
  ambiguities: ['West Germany vs Germany'],
};
const researcher = (plan: AiPlan, topics: string[] = []): Researcher => ({ model: 'scripted', plan: async () => plan, proposeTopics: async () => topics });

describe('DB-DISC discovery jobs and research', () => {
  it('DB-DISC-01 a researched evidence set keeps unverified countries out of the answers and cannot be approved silently', async () => {
    const a = await createUser();
    await makeAdmin(a);
    const jobId = Number(await rpc(a, 'admin_create_discovery_job', { p_kind: 'single', p_prompt: 'founding members of the Example Union' }));
    const [item] = await claim(jobId);
    const r = await processItem(item, store, { researcher: researcher(evidencePlan), fetchFn, ...(await ctx()) });
    expect(r, JSON.stringify(r)).toMatchObject({ status: 'done' });
    const [q] = await sql(`select status::text, origin, explicit_country_ids e, uncertain_country_ids u, completeness_status c, public.question_stage(q) stage from public.questions q where id = $1`, [r.question_id]);
    expect(q).toEqual({ status: 'ai_discovered', origin: 'research', e: ['DEU', 'FRA'], u: ['ITA'], c: 'unchecked', stage: 'discovered' });
    const ev = await sql(`select country_ids, excerpt from public.question_evidence where question_id = $1 order by id`, [r.question_id]);
    expect(ev.map((x) => x.country_ids)).toEqual([['FRA'], ['DEU']]);
    // Approving needs explicit confirmation, and an empty uncertain list.
    await expectError(rpc(a, 'admin_approve_researched', { p_id: r.question_id, p_confirm_checked: false }), 'confirmation_required');
    await expectError(rpc(a, 'admin_approve_researched', { p_id: r.question_id, p_confirm_checked: true }), 'countries_need_investigation');
    await rpc(a, 'admin_resolve_uncertain', { p_id: r.question_id, p_country: 'ITA', p_keep: false }); // admin checked Italy and dropped it
    await rpc(a, 'admin_approve_researched', { p_id: r.question_id, p_confirm_checked: true, p_note: 'Checked the treaty page.' });
    const [p] = await sql(`select status::text s, completeness_status c, verification_level v from public.questions where id = $1`, [r.question_id]);
    expect(p).toEqual({ s: 'published', c: 'complete', v: 'manual' });
    const [job] = await sql(`select status, items_done from public.discovery_jobs where id = $1`, [jobId]);
    expect(job).toEqual({ status: 'completed', items_done: 1 });
  });

  it('DB-DISC-02 a dataset-rule candidate is resolved by the database, not by the AI', async () => {
    const a = await createUser();
    await makeAdmin(a);
    const jobId = Number(await rpc(a, 'admin_create_discovery_job', { p_kind: 'single', p_prompt: 'countries larger than 2 million km2' }));
    const [item] = await claim(jobId);
    const plan: AiPlan = { ...evidencePlan, kind: 'dataset_rule', statement: 'Eliminate countries larger than 2,000,000 km².', rule: { attribute: 'area_km2', operator: 'gt', value: 2_000_000 }, countries: [{ name: 'Monaco', source_url: 'https://x.org/a', excerpt: 'nonsense from the model' }] };
    const r = await processItem(item, store, { researcher: researcher(plan), fetchFn, ...(await ctx()) });
    const [q] = await sql(`select status::text s, answer_type::text t, explicit_country_ids e, rule from public.questions where id = $1`, [r.question_id]);
    expect(q).toMatchObject({ s: 'pending_review', t: 'attribute_rule', e: [], rule: { attribute: 'area_km2', operator: 'gt', value: 2_000_000 } });
    await rpc(a, 'admin_approve_researched', { p_id: r.question_id, p_confirm_checked: false });
    const [v] = await sql(`select matching_country_ids m from public.question_versions where question_id = $1`, [r.question_id]);
    expect(v.m).toContain('RUS');
    expect(v.m).not.toContain('MCO');
  });

  it('DB-DISC-03 batch jobs: topics become items up to the batch size; pause, resume, cancel and retry; failures retry then fail', async () => {
    const a = await createUser();
    await makeAdmin(a);
    await expectError(rpc(a, 'admin_create_discovery_job', { p_kind: 'batch', p_prompt: 'sports hosting', p_group: 'sports', p_batch_size: 99 }), 'batch_size_invalid');
    const u = await createUser();
    await expectError(rpc(u, 'admin_create_discovery_job', { p_kind: 'single', p_prompt: 'anything at all' }), 'forbidden');
    await expectError(rpc(u, 'discovery_claim_items', { p_limit: 1 }), /permission denied/);
    const jobId = Number(await rpc(a, 'admin_create_discovery_job', { p_kind: 'batch', p_prompt: 'sports hosting', p_group: 'sports', p_batch_size: 2 }));
    const deps = { fetchFn, ...(await ctx()) };
    const [propose] = await claim(jobId);
    expect(propose.kind).toBe('propose');
    await processItem(propose, store, { ...deps, researcher: researcher(evidencePlan, ['Topic one', 'Topic two', 'Topic three']) });
    let list = await rpc(a, 'admin_list_discovery_jobs');
    let job = list.jobs.find((j: { id: number }) => Number(j.id) === jobId);
    expect(job.items.filter((i: { kind: string }) => i.kind === 'research').map((i: { topic: string }) => i.topic)).toEqual(['Topic one', 'Topic two']);
    expect(await rpc(a, 'admin_control_discovery_job', { p_id: jobId, p_action: 'pause' })).toBe('paused');
    expect(await claim(jobId)).toEqual([]); // paused jobs are not worked on
    expect(await rpc(a, 'admin_control_discovery_job', { p_id: jobId, p_action: 'resume' })).toBe('queued');
    // A temporary AI failure retries with backoff, then fails after the last attempt.
    const failing: Researcher = { model: 'scripted', plan: async () => { throw new Error('ai_unavailable'); }, proposeTopics: async () => [] };
    let [it1] = await claim(jobId, 1);
    expect(await processItem(it1, store, { ...deps, researcher: failing })).toMatchObject({ status: 'retrying' });
    for (let n = 0; n < 2; n++) {
      await sql(`update public.discovery_job_items set next_attempt_at = now() where id = $1`, [it1.id]);
      [it1] = await claim(jobId, 1);
      await processItem(it1, store, { ...deps, researcher: failing });
    }
    expect((await sql(`select status, attempts from public.discovery_job_items where id = $1`, [it1.id]))[0]).toEqual({ status: 'failed', attempts: 3 });
    expect(await rpc(a, 'admin_control_discovery_job', { p_id: jobId, p_action: 'retry' })).toBe('queued');
    expect((await sql(`select status, attempts from public.discovery_job_items where id = $1`, [it1.id]))[0]).toEqual({ status: 'queued', attempts: 0 });
    expect(await rpc(a, 'admin_control_discovery_job', { p_id: jobId, p_action: 'cancel' })).toBe('cancelled');
    list = await rpc(a, 'admin_list_discovery_jobs');
    job = list.jobs.find((j: { id: number }) => Number(j.id) === jobId);
    expect(job.items.filter((i: { status: string }) => i.status === 'cancelled').length).toBe(2);
    expect(list.limits).toMatchObject({ daily: 30, max_batch: 20, max_active: 3 });
  });

  it('DB-DISC-04 the daily limit stops automated research', async () => {
    const a = await createUser();
    await makeAdmin(a);
    const jobId = Number(await rpc(a, 'admin_create_discovery_job', { p_kind: 'single', p_prompt: 'limit check topic' }));
    await sql(`update public.game_config set value = '0' where key = 'discovery_daily_item_limit'`);
    try {
      expect(await claim(jobId)).toEqual([]);
    } finally {
      await sql(`update public.game_config set value = '30' where key = 'discovery_daily_item_limit'`);
      await rpc(a, 'admin_control_discovery_job', { p_id: jobId, p_action: 'cancel' });
    }
  });
});
