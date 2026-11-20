/**
 * Question intelligence (migration 9): taxonomy, lifecycle, evidence, completeness, approval, discovery topics.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { as, createUser, expectError, makeAdmin, pool, rpc, sql } from './helpers';

afterAll(() => pool.end());

async function admin() {
  const u = await createUser();
  await makeAdmin(u);
  return u;
}

const base = (s: string) => ({
  statement: s,
  category_id: 'organizations',
  difficulty: 3,
  definition: 'Members listed on the organization’s official member page on 1 November 2026.',
  source_name: 'Test organization',
  source_url: 'https://example.org/members',
  reference_period: '1 November 2026',
  explicit_country_ids: ['FRA', 'DEU', 'JPN'],
});

describe('DB-QI question intelligence', () => {
  it('DB-QI-01 players cannot use the new admin functions or read evidence and topics', async () => {
    const p = await createUser();
    await expectError(rpc(p, 'admin_question_library'), 'forbidden');
    await expectError(rpc(p, 'admin_save_topic', { p_id: null, p_data: { title: 'Some topic title' } }), 'forbidden');
    await expectError(rpc(p, 'admin_create_candidate', { p_topic_id: null, p_data: base('Eliminate test members.'), p_ai: null }), 'forbidden');
    await expectError(rpc(p, 'admin_save_category_v2', { p_id: 'x_cat', p_data: { name: 'X', group_id: 'other' } }), 'forbidden');
    const rows = await as({ uid: p }, async (q) => [await q('select * from public.question_topics'), await q('select * from public.question_evidence')]);
    expect(rows).toEqual([[], []]);
    await expectError(as({ uid: null }, (q) => q('select * from public.question_evidence')), /permission denied/);
  });



  it('DB-QI-04 rejecting or flagging needs a note; "AI discovered" and "published" cannot be set by hand', async () => {
    const a = await admin();
    const id = await rpc(a, 'admin_create_candidate', { p_topic_id: null, p_data: base(`Eliminate DB-QI-04 members ${Date.now()}.`), p_ai: null });
    expect((await sql(`select status from public.questions where id = $1`, [id]))[0].status).toBe('draft');
    await expectError(rpc(a, 'admin_set_question_status', { p_id: id, p_status: 'rejected' }), 'note_required');
    await expectError(rpc(a, 'admin_set_question_status', { p_id: id, p_status: 'needs_investigation' }), 'note_required');
    await expectError(rpc(a, 'admin_set_question_status', { p_id: id, p_status: 'ai_discovered' }), 'ai_discovered_is_system_only');
    await expectError(rpc(a, 'admin_set_question_status', { p_id: id, p_status: 'published' }), 'use_publish');
    await rpc(a, 'admin_set_question_status', { p_id: id, p_status: 'needs_investigation', p_note: 'wording unclear' });
    const ev = await sql(`select action, details->>'note' note from public.question_events where question_id = $1 order by id`, [id]);
    expect(ev.at(-1)).toEqual({ action: 'status:needs_investigation', note: 'wording unclear' });
    await rpc(a, 'admin_set_question_status', { p_id: id, p_status: 'archived' });
  });

  it('DB-QI-05 evidence is validated and only soft-deleted (history kept)', async () => {
    const a = await admin();
    const id = await rpc(a, 'admin_create_candidate', { p_topic_id: null, p_data: base(`Eliminate DB-QI-05 members ${Date.now()}.`), p_ai: null });
    await expectError(rpc(a, 'admin_add_evidence', { p_question_id: id, p_data: { source_name: 'x', source_url: 'http://insecure.example', country_ids: [] } }), 'source_url_invalid');
    await expectError(rpc(a, 'admin_add_evidence', { p_question_id: id, p_data: { source_name: 'xx', source_url: 'https://ok.example', country_ids: ['ZZZ'] } }), 'country_unknown');
    const eid = await rpc(a, 'admin_add_evidence', { p_question_id: id, p_data: { source_name: 'Source', source_url: 'https://ok.example/page', country_ids: ['FRA'] } });
    await rpc(a, 'admin_remove_evidence', { p_id: eid, p_reason: 'duplicate' });
    const [row] = await sql(`select deleted_at is not null deleted from public.question_evidence where id = $1`, [eid]);
    expect(row.deleted).toBe(true);
    const actions = (await sql(`select action from public.question_events where question_id = $1`, [id])).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['evidence_added', 'evidence_removed']));
    await rpc(a, 'admin_set_question_status', { p_id: id, p_status: 'archived' });
  });

  it('DB-QI-06 a disabled category or group leaves the generator pool; published versions are untouched', async () => {
    const a = await admin();
    const poolCats = async () => new Set(((await rpc(a, 'admin_generator_pool')) as { category: string; group: string }[]).map((q) => q.category));
    const before = await poolCats();
    expect(before.has('economy')).toBe(true);
    const [cat] = await sql(`select name, names, group_id, description, sort_order from public.question_categories where id = 'economy'`);
    try {
      await rpc(a, 'admin_save_category_v2', { p_id: 'economy', p_data: { ...cat, enabled: false } });
      expect((await poolCats()).has('economy')).toBe(false);
      await sql(`update public.question_category_groups set enabled = false where id = 'people_society'`);
      expect((await poolCats()).has('demographics')).toBe(false);
    } finally {
      await rpc(a, 'admin_save_category_v2', { p_id: 'economy', p_data: { ...cat, enabled: true } });
      await sql(`update public.question_category_groups set enabled = true where id = 'people_society'`);
    }
    expect((await poolCats()).has('economy')).toBe(true);
    const items = (await rpc(a, 'admin_generator_pool')) as { group: string }[];
    expect(items.every((q) => typeof q.group === 'string')).toBe(true);
  });

  it('DB-QI-07 the library lists answer sets for search by country (admins only)', async () => {
    const a = await admin();
    const lib = (await rpc(a, 'admin_question_library')) as { status: string; answer_type: string; country_ids: string[] }[];
    const published = lib.filter((r) => r.status === 'published');
    expect(published.length).toBeGreaterThan(0);
    expect(published.every((r) => r.country_ids.length > 0)).toBe(true);
  });

  it('DB-QI-08 theme and audio analytics events are accepted', async () => {
    await rpc(null, 'track_event', { p_event: 'theme_changed', p_props: { theme: 'dark' }, p_anon_id: 'anon-qi-0001' });
    await rpc(null, 'track_event', { p_event: 'audio_changed', p_props: { muted: true }, p_anon_id: 'anon-qi-0001' });
    await expectError(rpc(null, 'track_event', { p_event: 'made_up', p_props: {}, p_anon_id: 'anon-qi-0001' }), 'event_invalid');
  });
});
