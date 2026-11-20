import { SEED_QUESTIONS } from '../../data/questions/seed-questions';
import { afterAll, describe, expect, it } from 'vitest';
import { as, createUser, expectError, makeAdmin, pool, rpc, sql } from './helpers';
import { engineQuestionsFromSeed } from '../../scripts/lib/load';

afterAll(() => pool.end());

describe('DB-REG country registry', () => {
  it('DB-REG-01 has exactly 195 playable entities: 193 UN members + Holy See + Palestine', async () => {
    const rows = await sql(`select entity_type, count(*)::int n from public.countries where playable group by 1 order by 1`);
    expect(rows).toEqual([
      { entity_type: 'un_member_state', n: 193 },
      { entity_type: 'un_observer_state', n: 2 },
    ]);
  });
  it('DB-REG-02 Kosovo and Western Sahara are present on the map but not playable', async () => {
    const rows = await sql(`select geometry_id, playable, exclusion_code from public.countries where geometry_id in ('KOS','SAH') order by 1`);
    expect(rows).toEqual([
      { geometry_id: 'KOS', playable: false, exclusion_code: 'contested_state' },
      { geometry_id: 'SAH', playable: false, exclusion_code: 'contested_state' },
    ]);
    expect(await sql(`select 1 from public.countries where id in ('XKX','KOS','ESH')`)).toHaveLength(0);
  });
  it('DB-REG-03 Holy See maps to Vatican geometry and Palestine to PSX', async () => {
    const rows = await sql(`select id, name, geometry_id, continent from public.countries where id in ('VAT','PSE') order by id`);
    expect(rows).toEqual([
      { id: 'PSE', name: 'State of Palestine', geometry_id: 'PSX', continent: 'asia_oceania' },
      { id: 'VAT', name: 'Holy See', geometry_id: 'VAT', continent: 'europe' },
    ]);
  });
  it('DB-REG-04 every playable country has exactly one continent; constraint rejects a playable row without one', async () => {
    expect(await sql(`select id from public.countries where playable and continent is null`)).toHaveLength(0);
    await expectError(sql(`insert into public.countries (id, name, entity_type, playable, geometry_id, feature_id) values ('ZZZ','Test','un_member_state',true,'ZZZ',99999)`), 'playable_needs_continent');
  });
  it('DB-REG-05 anon can read the registry but not facts', async () => {
    const n = await as({ uid: null }, (q) => q(`select count(*)::int n from public.countries`));
    expect(n[0].n).toBeGreaterThan(195);
    await expectError(as({ uid: null }, (q) => q(`select * from public.country_facts limit 1`)), 'permission denied');
  });
});

describe('DB-QST question pool, publishing and versioning', () => {
  it('DB-QST-02 SQL rule resolution equals the TypeScript engine for every seed question', async () => {
    const rows = await sql(`select q.seed_key, v.matching_country_ids m, v.unknown_country_ids u from public.question_versions v join public.questions q on q.id = v.question_id where v.version = 1 and q.seed_key = any($1)`, [SEED_QUESTIONS.map((q) => q.key)]);
    const { questions } = engineQuestionsFromSeed();
    for (const r of rows) {
      const tq = questions.find((x) => x.questionId === r.seed_key)!;
      expect([...r.m].sort(), r.seed_key).toEqual(tq.matching);
      expect([...r.u].sort(), r.seed_key).toEqual(tq.unknown);
    }
    expect(rows.length).toBe(43);
  });
  it('DB-QST-03 missing data is reported as unknown, never as a non-match', async () => {
    const [r] = await sql(`select public.resolve_rule('{"attribute":"nuclear_electricity_twh","operator":"gt","value":0}'::jsonb) as x`);
    const parsed = String(r.x);
    expect(parsed).toContain('VAT'); // Holy See has no energy data -> unknown
  });


  it('DB-QST-05 validation rejects bad questions (empty statement, bad difficulty, unknown country, missing source, high leakage, name-based)', async () => {
    const admin = await createUser();
    await makeAdmin(admin);
    const id = await rpc(admin, 'admin_save_question', {
      p_id: null,
      p_data: { statement: 'Countries whose name starts with B', category_id: 'geography', difficulty: 3, answer_type: 'explicit_country_set', explicit_country_ids: ['FRA', 'X_KOS', 'QQQ'], leakage_risk: 'high', definition: 'short' },
    });
    const report = await rpc(admin, 'admin_validate_question', { p_id: id });
    await expectError(rpc(admin, 'admin_save_question', { p_id: null, p_data: { statement: 'x', category_id: 'nope', answer_type: 'attribute_rule', rule: {} } }), 'category_invalid');
    await expectError(rpc(admin, 'admin_save_question', { p_id: null, p_data: { statement: 'x', difficulty: 9, answer_type: 'attribute_rule', rule: {} } }), 'difficulty_invalid');
    for (const code of ['name_based', 'definition_unclear', 'source_missing', 'source_url_invalid', 'leakage_high', 'country_unknown', 'country_not_playable', 'answer_not_confirmed_complete'])
      expect(report.errors, code).toContain(code);
    await expectError(sql(`update public.questions set difficulty = 6 where id = $1`, [id]), 'check');
  });


  it('DB-QST-07 automatic verification can only be set by the system', async () => {
    const admin = await createUser();
    await makeAdmin(admin);
    const [q] = await sql(`select id from public.questions where status = 'draft' limit 1`);
    await expectError(rpc(admin, 'admin_set_question_status', { p_id: q.id, p_status: 'automatically_verified' }), 'automatic_verification_is_system_only');
  });
});
