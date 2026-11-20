/**
 * Library expansion and freshness (migration 12): dataset questions resolve identically in SQL and TypeScript,
 * wait for an administrator, bulk actions need a typed confirmation, superseded questions leave the live pool
 * without being deleted, and the audit reports review dates and duplicates.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { createUser, expectError, makeAdmin, pool, rpc, sql } from './helpers';
import { LIBRARY_QUESTIONS } from '../../data/questions/library-questions';
import { loadFacts, loadRegistry } from '../../scripts/lib/load';
import { resolveAttributeRule } from '../../src/lib/engine/rules';

afterAll(() => pool.end());
const idOf = async (key: string) => (await sql(`select id from public.questions where seed_key = $1`, [key]))[0].id as string;
const admin = async () => {
  const a = await createUser();
  await makeAdmin(a);
  return a;
};

describe('DB-LIB question library', () => {
  it('DB-LIB-01 every library question resolves the same in SQL and TypeScript, and none is live before approval', async () => {
    const reg = loadRegistry();
    const { facts } = loadFacts();
    const playable = reg.filter((c: { playable: boolean }) => c.playable).map((c: { id: string }) => c.id);
    const rows = await sql<{ seed_key: string; status: string; m: string[]; u: string[] }>(
      `select q.seed_key, q.status::text, r.matching m, r.unknown u from public.questions q cross join lateral public.resolve_question(q) r where q.seed_key = any($1)`,
      [LIBRARY_QUESTIONS.map((q) => q.key)],
    );
    expect(rows.length).toBe(LIBRARY_QUESTIONS.length);
    for (const r of rows) {
      const lq = LIBRARY_QUESTIONS.find((q) => q.key === r.seed_key)!;
      const ts = resolveAttributeRule(lq.rule!, playable, facts);
      expect([...r.m].sort(), r.seed_key).toEqual([...ts.matching].sort());
      expect([...r.u].sort(), r.seed_key).toEqual([...ts.unknown].sort());
      expect(r.m.length, r.seed_key).toBeGreaterThanOrEqual(lq.minMatches ?? 2);
    }
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(['pending_review']));
    // One-sided border entries are dropped: Sri Lanka has no land border with India.
    expect(rows.find((r) => r.seed_key === 'borders_ind')!.m).not.toContain('LKA');
  });

  it('DB-LIB-02 bulk approval needs the exact typed confirmation and only takes dataset-rule questions', async () => {
    const a = await admin();
    const ids = [await idOf('lang_swa'), await idOf('region_polynesia')];
    await expectError(rpc(a, 'admin_bulk_review', { p_ids: ids, p_action: 'approve', p_confirm: 'APPROVE' }), 'confirmation_mismatch');
    await expectError(rpc(a, 'admin_bulk_review', { p_ids: ids, p_action: 'approve', p_confirm: 'APPROVE 3' }), 'confirmation_mismatch');
    const u = await createUser();
    await expectError(rpc(u, 'admin_bulk_review', { p_ids: ids, p_action: 'approve', p_confirm: 'APPROVE 2' }), 'forbidden');
    const antarctic = await idOf('antarctic_claims'); // explicit set awaiting evidence: never bulk-approved
    const r = await rpc(a, 'admin_bulk_review', { p_ids: [...ids, antarctic], p_action: 'approve', p_confirm: 'APPROVE 3' });
    expect(r.done).toBe(2);
    expect(r.skipped).toEqual([{ id: antarctic, reason: 'needs_individual_review' }]);
    const st = await sql(`select status::text s, current_version v from public.questions where id = any($1)`, [ids]);
    expect(st).toEqual([{ s: 'published', v: 1 }, { s: 'published', v: 1 }]);
    const poolIds = (await rpc(a, 'admin_generator_pool')).map((p: { questionId: string }) => p.questionId);
    expect(poolIds).toEqual(expect.arrayContaining(ids));
  });

  it('DB-LIB-03 once a newer question is live, the older one leaves the pool but stays in the library', async () => {
    const a = await admin();
    const oldId = await idOf('renew_gt_80');
    const newKey = LIBRARY_QUESTIONS.find((q) => q.supersedes?.includes('renew_gt_80'))!.key;
    const newId = await idOf(newKey);
    await rpc(a, 'admin_bulk_review', { p_ids: [newId], p_action: 'approve', p_confirm: 'APPROVE 1' });
    const [old] = await sql(`select status::text s, freshness_status f, superseded_by b from public.questions where id = $1`, [oldId]);
    expect(old).toEqual({ s: 'published', f: 'outdated', b: newId });
    let poolIds = (await rpc(a, 'admin_generator_pool')).map((p: { questionId: string }) => p.questionId);
    expect(poolIds).toContain(newId);
    expect(poolIds).not.toContain(oldId);
    const lib = await rpc(a, 'admin_question_library');
    expect(lib.find((q: { id: string }) => q.id === oldId)).toMatchObject({ freshness_status: 'outdated', stage: 'published' });
    // Taking the replacement out of play brings the older question back.
    await rpc(a, 'admin_unpublish_question', { p_id: newId });
    await rpc(a, 'admin_audit_library');
    poolIds = (await rpc(a, 'admin_generator_pool')).map((p: { questionId: string }) => p.questionId);
    expect(poolIds).toContain(oldId);
  });

  it('DB-LIB-04 the audit flags old data for review, lists duplicates, and admins can mark a question reviewed', async () => {
    const a = await admin();
    const report = await rpc(a, 'admin_audit_library');
    const gdp = report.attention.find((x: { statement: string }) => x.statement === 'Eliminate countries with a GDP above 1 trillion US dollars.');
    expect(gdp).toMatchObject({ freshness_status: 'review_due', reference_period: '2023' });
    expect(Array.isArray(report.duplicates)).toBe(true);
    const id = gdp.id;
    await rpc(a, 'admin_mark_reviewed', { p_id: id, p_next_review: '2027-07-01', p_note: 'No newer World Bank year in the mirror yet.' });
    const [q] = await sql(`select freshness_status f, next_review_at::text n from public.questions where id = $1`, [id]);
    expect(q).toEqual({ f: 'current', n: '2027-07-01' });
    const u = await createUser();
    await expectError(rpc(u, 'admin_audit_library'), 'forbidden');
  });

  it('DB-LIB-05 republishing refreshes a published dataset question to a new version; history is kept', async () => {
    const a = await admin();
    const id = await idOf('pop_gt_50m');
    const [before] = await sql(`select current_version v from public.questions where id = $1`, [id]);
    await expectError(rpc(a, 'admin_bulk_review', { p_ids: [id], p_action: 'republish', p_confirm: 'APPROVE 1' }), 'confirmation_mismatch');
    const r = await rpc(a, 'admin_bulk_review', { p_ids: [id], p_action: 'republish', p_confirm: 'REPUBLISH 1' });
    expect(r.done).toBe(1);
    const [after] = await sql(`select status::text s, current_version v from public.questions where id = $1`, [id]);
    expect(after).toEqual({ s: 'published', v: before.v + 1 });
    const [{ n }] = await sql(`select count(*)::int n from public.question_versions where question_id = $1`, [id]);
    expect(n).toBe(before.v + 1);
  });

  it('DB-LIB-06 workflow stages use the requested vocabulary', async () => {
    const rows = await sql(`select q.seed_key k, public.question_stage(q) s from public.questions q where q.seed_key in ('antarctic_claims', 'fixture_test_only', 'pop_gt_100m')`);
    expect(Object.fromEntries(rows.map((r) => [r.k, r.s]))).toEqual({ antarctic_claims: 'ready_for_review', fixture_test_only: 'draft', pop_gt_100m: 'published' });
  });
});
