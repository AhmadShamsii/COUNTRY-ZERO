import { LIBRARY_QUESTIONS } from '../../data/questions/library-questions';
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
  it('DB-QST-01 seed publishes every automatically verified question; fixture and pending stay unpublished', async () => {
    const count = (keys: string[]) =>
      sql(`select count(*) filter (where current_version >= 1)::int published, count(*) filter (where current_version = 0)::int unpublished from public.questions where seed_key = any($1)`, [keys]);
    // 2 seed questions stay unpublished.
    expect((await count(SEED_QUESTIONS.map((q) => q.key)))[0]).toEqual({ published: 43, unpublished: 2 });
    // The library expansion waits for an administrator's approval (other test files approve a few of them on purpose).
    const lib = (await count(LIBRARY_QUESTIONS.map((q) => q.key)))[0];
    expect(lib.published + lib.unpublished).toBe(LIBRARY_QUESTIONS.length);
    const never = await sql(`select seed_key, status::text from public.questions where seed_key in ('fixture_test_only', 'antarctic_claims') order by 1`);
    expect(never).toEqual([{ seed_key: 'antarctic_claims', status: 'pending_review' }, { seed_key: 'fixture_test_only', status: 'draft' }]);
  });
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

  it('DB-QST-04 admin can create, validate, verify and publish a new question; editing creates a new version and preserves the old one', async () => {
    const admin = await createUser();
    await makeAdmin(admin);
    const id = await rpc(admin, 'admin_save_question', {
      p_id: null,
      p_data: {
        statement: 'Eliminate countries with a population greater than 70 million.',
        category_id: 'demographics', difficulty: 2, answer_type: 'attribute_rule',
        rule: { attribute: 'population', operator: 'gt', value: 70000000 },
        definition: 'World Bank total population 2023 greater than 70,000,000 people.',
        source_name: 'World Bank', source_url: 'https://data.worldbank.org/indicator/SP.POP.TOTL', reference_period: '2023',
      },
    });
    const report = await rpc(admin, 'admin_validate_question', { p_id: id });
    expect(report.errors).toEqual([]);
    expect(report.matching.length).toBeGreaterThan(10);
    await expectError(rpc(admin, 'admin_publish_question', { p_id: id }), 'not_verified');
    await expectError(rpc(admin, 'admin_set_question_status', { p_id: id, p_status: 'manually_verified', p_note: '' }), 'verification_note_required');
    await rpc(admin, 'admin_set_question_status', { p_id: id, p_status: 'manually_verified', p_note: 'Checked against World Bank WDI.' });
    const v1 = await rpc(admin, 'admin_publish_question', { p_id: id });
    // edit -> back to draft, old version untouched
    await rpc(admin, 'admin_save_question', {
      p_id: id,
      p_data: {
        statement: 'Eliminate countries with a population greater than 80 million.', category_id: 'demographics', difficulty: 2,
        answer_type: 'attribute_rule', rule: { attribute: 'population', operator: 'gt', value: 80000000 },
        definition: 'World Bank total population 2023 greater than 80,000,000 people.', source_name: 'World Bank',
        source_url: 'https://data.worldbank.org/indicator/SP.POP.TOTL', reference_period: '2023',
      },
    });
    const [q] = await sql(`select status::text, current_version from public.questions where id = $1`, [id]);
    expect(q).toEqual({ status: 'draft', current_version: 1 });
    await rpc(admin, 'admin_set_question_status', { p_id: id, p_status: 'manually_verified', p_note: 'Re-checked.' });
    const v2 = await rpc(admin, 'admin_publish_question', { p_id: id });
    expect(v2).not.toBe(v1);
    const versions = await sql(`select version, statement from public.question_versions where question_id = $1 order by version`, [id]);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[0].statement).toContain('70 million');
    await expectError(sql(`update public.question_versions set statement = 'x' where id = $1`, [v1]), 'immutable_record');
    const events = await sql(`select action from public.question_events where question_id = $1 order by id`, [id]);
    expect(events.map((e) => e.action)).toEqual(['created', 'status:manually_verified', 'published', 'updated', 'status:manually_verified', 'published']);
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

  it('DB-QST-06 fixtures and unverified disputed questions can never be published', async () => {
    const admin = await createUser();
    await makeAdmin(admin);
    const [fx] = await sql(`select id from public.questions where is_fixture limit 1`);
    await expectError(rpc(admin, 'admin_set_question_status', { p_id: fx.id, p_status: 'manually_verified', p_note: 'x' }), 'fixture_not_publishable');
    await expectError(rpc(admin, 'admin_publish_question', { p_id: fx.id }), 'fixture_not_publishable');
    const [ant] = await sql(`select id from public.questions where seed_key = 'antarctic_claims'`);
    await expectError(rpc(admin, 'admin_publish_question', { p_id: ant.id }), 'not_verified');
  });

  it('DB-QST-07 automatic verification can only be set by the system', async () => {
    const admin = await createUser();
    await makeAdmin(admin);
    const [q] = await sql(`select id from public.questions where status = 'draft' limit 1`);
    await expectError(rpc(admin, 'admin_set_question_status', { p_id: q.id, p_status: 'automatically_verified' }), 'automatic_verification_is_system_only');
  });
});
