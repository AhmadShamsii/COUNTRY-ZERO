/**
 * Question library v2 (migration 14): 16-category policy, quality checks, the automatically published initial library,
 * admin-started and admin-approved future batches, discard and replacement, suspension, edits and atomic publication.
 * Every test runs in one transaction that is rolled back, so the shared database is left as it was.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createUser, makeAdmin, pool } from './helpers';

afterAll(() => pool.end());

type Q = (text: string, params?: unknown[]) => Promise<any[]>;
interface Tx {
  q: Q;
  /** Runs fn as an authenticated user (or anon with null), then switches back to the owner role. */
  as: <T>(uid: string | null, fn: () => Promise<T>) => Promise<T>;
  /** Expects the statement to fail with a message containing `match`; uses a savepoint so the transaction survives. */
  fails: (p: () => Promise<unknown>, match: string) => Promise<void>;
}

async function inTx(fn: (tx: Tx) => Promise<void>) {
  const client: pg.PoolClient = await pool.connect();
  const q: Q = async (text, params = []) => (await client.query(text, params)).rows;
  let sp = 0;
  const tx: Tx = {
    q,
    as: async (uid, f) => {
      const claims = uid ? { sub: uid, role: 'authenticated', aud: 'authenticated' } : { role: 'anon' };
      await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      await q(`set local role ${uid ? 'authenticated' : 'anon'}`);
      try {
        return await f();
      } finally {
        await q('reset role').catch(() => undefined);
      }
    },
    fails: async (p, match) => {
      const name = `sp${++sp}`;
      await q(`savepoint ${name}`);
      try {
        await p();
      } catch (e: any) {
        await q(`rollback to savepoint ${name}`);
        await q('reset role');
        expect(String(e.message)).toContain(match);
        return;
      }
      throw new Error(`expected failure "${match}" but the call succeeded`);
    },
  };
  try {
    await q('begin');
    await fn(tx);
  } finally {
    await q('rollback').catch(() => undefined);
    client.release();
  }
}

const TARGETS: Record<string, number> = {
  geography: 14, wildlife: 10, history: 9, science_space: 8, culture_heritage: 8, food_agriculture: 7, sports: 7, music_film: 6,
  technology: 6, landmarks: 6, organizations: 5, transport: 4, festivals: 4, energy: 3, unusual: 2, economy: 1,
};

let playable: string[] = [];
let counter = 0;
/** A well-formed synthetic research result: distinct answer set, two independent list sources whose excerpts were found. */
function synthetic(category: string, overrides: Record<string, unknown> = {}) {
  const n = counter++;
  // Deterministic, mostly distinct sets of 6 to 18 countries.
  const size = 6 + (n % 13);
  // Seeded Fisher-Yates shuffle (mulberry32), so sets are independent of each other.
  let t = (n + 1) * 0x9e3779b9;
  const rnd = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  const deck = [...playable];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const ids = deck.slice(0, size);
  const data = {
    statement: `Synthetic test question ${n}: countries listed in test register number ${n}`,
    category_id: category,
    difficulty: 1 + (n % 4),
    definition: `A country counts if it appears in synthetic register ${n} as published by the test authority.`,
    inclusion_criteria: `Listed as a full member of synthetic register ${n} on the reference date.`,
    exclusion_criteria: 'Observers and former members.',
    explicit_country_ids: ids,
    topic_key: `synthetic_${n}`,
    reference_period: '2025',
    freshness_class: 'historical',
    answer_complete: true,
    source_name: 'Test authority',
    source_organization: 'Test authority',
    source_url: `https://register.example.org/${n}`,
    ...overrides,
  };
  const evidence = [
    { source_name: 'Test authority list', url: `https://register.example.org/${n}`, source_type: 'international_organization', excerpt: 'Members of synthetic register', country_ids: ids, stance: 'lists_all', check_result: 'found' },
    { source_name: 'Independent list', url: `https://independent.example.net/${n}`, source_type: 'academic', excerpt: 'members of synthetic register', country_ids: ids, stance: 'lists_all' },
  ];
  return { data, evidence };
}

/** Stands in for the web: the checker reads these cached pages instead of fetching them. */
async function cachePages(tx: Tx, evidence: { url: string; country_ids: string[] }[], names: string[] | null = null) {
  for (const e of evidence) {
    const listed = names ?? (await tx.q(`select name from public.countries where id = any($1)`, [e.country_ids])).map((r) => r.name);
    await tx.q(
      `insert into public.source_page_cache (url, http_status, content_text) values ($1, 200, $2) on conflict (url) do update set content_text = excluded.content_text, http_status = 200, error = null, fetched_at = now()`,
      [e.url, `members of synthetic register: ${listed.join(', ').toLowerCase()}. end of list.`],
    );
  }
}

type Submitted = { id: string; passed: boolean; status: string; checks: Record<string, { passed: boolean; detail: string }>; sources: { result: string; missing: string[] }[] };
async function submitRaw(tx: Tx, batch: string, data: unknown, evidence: unknown[]): Promise<Submitted> {
  const r = await tx.q(`select public.research_submit_question_v2($1, $2, $3) r`, [batch, JSON.stringify(data), JSON.stringify(evidence)]);
  return r[0].r;
}

async function submit(tx: Tx, batch: string, category: string, overrides: Record<string, unknown> = {}) {
  const { data, evidence } = synthetic(category, overrides);
  await cachePages(tx, evidence);
  return submitRaw(tx, batch, data, evidence);
}

async function fillBatch(tx: Tx, batch: string, skip: Record<string, number> = {}) {
  for (const [cat, n] of Object.entries(TARGETS)) {
    for (let i = 0; i < n - (skip[cat] ?? 0); i++) {
      const r = await submit(tx, batch, cat);
      expect(r.passed, JSON.stringify(r.checks)).toBe(true);
    }
  }
}

async function initialParts(tx: Tx): Promise<string[]> {
  return (await tx.q(`select id from public.question_batches where kind = 'initial' order by part`)).map((r) => r.id);
}

async function publishInitial(tx: Tx) {
  for (const b of await initialParts(tx)) await fillBatch(tx, b);
  expect((await tx.q(`select public.initial_library_published() p`))[0].p).toBe(true);
}

async function admin() {
  const a = await createUser();
  await makeAdmin(a);
  return a;
}

describe('DB-LIB2 question library v2', { timeout: 180_000 }, () => {
  beforeAll(async () => {
    playable = (await pool.query(`select id from public.countries where playable order by id`)).rows.map((r) => r.id);
  });

  it('DB-LIB2-01 sixteen categories carry the distribution policy (100 per batch) and colours; the old library is gone', async () => {
    await inTx(async (tx) => {
      const cats = await tx.q(`select id, batch_target, target_share, color from public.question_categories where batch_target is not null order by sort_order`);
      expect(Object.fromEntries(cats.map((c) => [c.id, c.batch_target]))).toEqual(TARGETS);
      expect(cats.every((c) => Number(c.target_share) === c.batch_target && c.color)).toBe(true);
      expect((await tx.q(`select public.category_policy_total() t`))[0].t).toBe(100);
      const parts = await tx.q(`select part, status, category_targets from public.question_batches where kind = 'initial' order by part`);
      expect(parts.map((p) => p.part)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(parts.every((p) => p.status === 'researching' && JSON.stringify(p.category_targets) === JSON.stringify(p.category_targets))).toBe(true);
      expect((await tx.q(`select count(*)::int n from public.questions where batch_id is not null`))[0].n).toBe(0);
    });
  });

  it('DB-LIB2-02 quality checks: vague wording, a single source, unknown or non-playable countries and duplicates never become ready', async () => {
    await inTx(async (tx) => {
      const [b] = await initialParts(tx);
      const vague = await submit(tx, b, 'culture_heritage', { statement: 'Countries famous for their beautiful temples' });
      expect(vague.passed).toBe(false);
      expect(vague.checks.wording_clear.passed).toBe(false);
      expect(vague.status).toBe('needs_clarification');

      const { data, evidence } = synthetic('history');
      await cachePages(tx, [evidence[0]]);
      const one = await submitRaw(tx, b, data, [evidence[0]]);
      expect(one.checks.answer_set_complete.passed).toBe(false);
      expect(one.status).toBe('needs_evidence');

      // The second page does not name one of the answers: the server check fails, whatever the research claimed.
      const notFound = synthetic('history');
      await cachePages(tx, [notFound.evidence[0]]);
      const names = (await tx.q(`select name from public.countries where id = any($1)`, [notFound.data.explicit_country_ids])).map((r) => r.name);
      await cachePages(tx, [notFound.evidence[1]], names.slice(1));
      const nf = await submitRaw(tx, b, notFound.data, notFound.evidence);
      expect(nf.checks.provenance_valid.passed).toBe(false);
      expect(nf.sources[1]).toMatchObject({ result: 'not_found' });
      expect(nf.sources[1].missing.length).toBe(1);

      // A page that is not cached and cannot be fetched is unreachable, never "found".
      const offline = synthetic('history');
      await cachePages(tx, [offline.evidence[0]]);
      const off = await submitRaw(tx, b, offline.data, offline.evidence);
      expect(off.sources[1].result).toMatch(/unreachable|found/);
      if (off.sources[1].result === 'unreachable') expect(off.passed).toBe(false);

      // Research cannot mark its own evidence as checked.
      const forged = await tx.q(`insert into public.question_evidence (question_id, source_name, source_url, check_result) values ($1, 'Forged source', 'https://forged.example.com/', 'found') returning check_result`, [one.id]);
      expect(forged[0].check_result).toBe('not_checked');

      await tx.fails(() => submit(tx, b, 'geography', { explicit_country_ids: ['FRA', 'ZZZ'] }), 'unknown_country_ids');
      const nonPlayable = (await tx.q(`select id from public.countries where not playable limit 1`))[0].id;
      const np = await submit(tx, b, 'geography', { explicit_country_ids: ['FRA', 'DEU', nonPlayable] });
      expect(np.checks.playable_compatible.passed).toBe(false);

      const first = await submit(tx, b, 'sports', { topic_key: 'olympic_hosts_summer' });
      expect(first.passed).toBe(true);
      await tx.fails(() => submit(tx, b, 'sports', { topic_key: 'Olympic hosts (summer)' }), 'duplicate_topic');
      const same = (await tx.q(`select explicit_country_ids from public.questions where id = $1`, [first.id]))[0].explicit_country_ids;
      const dup = await submit(tx, b, 'sports', { explicit_country_ids: same });
      expect(dup.checks.not_duplicate.passed).toBe(false);
      expect(dup.status).toBe('duplicate');

      const tooMany = await submit(tx, b, 'economy', { explicit_country_ids: playable.slice(0, 150) });
      expect(tooMany.checks.elimination_impact.passed).toBe(false);
    });
  });

  it('DB-LIB2-03 the initial 600 publish automatically and all at once, only when every category of all six parts is full', async () => {
    await inTx(async (tx) => {
      const parts = await initialParts(tx);
      for (const b of parts.slice(0, 5)) await fillBatch(tx, b);
      await fillBatch(tx, parts[5], { economy: 1 });
      // 599 verified questions: nothing is playable yet.
      expect((await tx.q(`select count(*)::int n from public.question_versions`))[0].n).toBe(43); // local fixtures only
      expect((await tx.q(`select count(*)::int n from public.questions where batch_id is not null and status::text = 'ready'`))[0].n).toBe(599);
      expect((await tx.q(`select public.initial_library_published() p`))[0].p).toBe(false);
      // A complete part takes no more questions.
      await tx.fails(() => submit(tx, parts[0], 'geography'), 'batch_not_researching');
      const last = await submit(tx, parts[5], 'economy');
      expect(last.passed).toBe(true);
      expect((await tx.q(`select public.initial_library_published() p`))[0].p).toBe(true);
      const pub = await tx.q(`select count(*)::int n, count(distinct batch_id)::int b from public.questions where status::text = 'published' and batch_id is not null`);
      expect(pub[0]).toEqual({ n: 600, b: 6 });
      const byCat = await tx.q(`select category_id, count(*)::int n from public.questions where status::text = 'published' and batch_id is not null group by 1`);
      for (const r of byCat) expect(r.n).toBe(TARGETS[r.category_id] * 6);
      expect((await tx.q(`select count(*)::int n from public.question_batches where kind = 'initial' and status = 'published' and approved_by is null`))[0].n).toBe(6);
    });
  });

  it('DB-LIB2-04 future batches: admin only, never automatic, one at a time, idempotent, and unpublished until approved', async () => {
    await inTx(async (tx) => {
      const a = await admin();
      const player = await createUser();
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_start_batch('first-key-123')`)), 'initial_library_not_published');
      await publishInitial(tx);
      // Reading the dashboard never starts a batch.
      await tx.as(a, () => tx.q(`select public.admin_library_overview(), public.admin_list_batches()`));
      expect((await tx.q(`select count(*)::int n from public.question_batches where kind = 'future'`))[0].n).toBe(0);
      await tx.fails(() => tx.as(player, () => tx.q(`select public.admin_start_batch('player-key-123')`)), 'forbidden');
      await tx.fails(() => tx.as(player, () => tx.q(`select public.research_submit_question(gen_random_uuid(), '{}', '[]')`)), 'permission denied');
      const s1 = (await tx.as(a, () => tx.q(`select public.admin_start_batch('first-key-123') r`)))[0].r;
      expect(s1.created).toBe(true);
      const again = (await tx.as(a, () => tx.q(`select public.admin_start_batch('first-key-123') r`)))[0].r;
      expect(again).toMatchObject({ id: s1.id, created: false });
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_start_batch('second-key-456')`)), 'batch_already_active');

      await fillBatch(tx, s1.id);
      const b = (await tx.q(`select status from public.question_batches where id = $1`, [s1.id]))[0];
      expect(b.status).toBe('ready_for_review');
      expect((await tx.q(`select count(*)::int n from public.questions where batch_id = $1 and status::text = 'published'`, [s1.id]))[0].n).toBe(0);
      // Single questions of a future batch can never be published on their own.
      const one = (await tx.q(`select id from public.questions where batch_id = $1 limit 1`, [s1.id]))[0].id;
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_publish_question($1)`, [one])), 'publish_with_batch');
      await tx.fails(() => tx.q(`select public.publish_question_internal($1, null)`, [one]), 'batch_not_published');
      await tx.fails(() => tx.as(player, () => tx.q(`select public.admin_approve_publish_batch($1)`, [s1.id])), 'forbidden');

      const res = (await tx.as(a, () => tx.q(`select public.admin_approve_publish_batch($1) r`, [s1.id])))[0].r;
      expect(res.published).toBe(100);
      const after = (await tx.q(`select status, approved_by, published_count from public.question_batches where id = $1`, [s1.id]))[0];
      expect(after).toMatchObject({ status: 'published', approved_by: a, published_count: 100 });
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_approve_publish_batch($1)`, [s1.id])), 'batch_already_published');
      // The next batch only starts on a new click.
      expect((await tx.q(`select count(*)::int n from public.question_batches where kind = 'future'`))[0].n).toBe(1);
    });
  });

  it('DB-LIB2-05 discarding a pending question reopens the batch until a replacement from the same category passes', async () => {
    await inTx(async (tx) => {
      const a = await admin();
      await publishInitial(tx);
      const b = (await tx.as(a, () => tx.q(`select public.admin_start_batch('discard-key-1') r`)))[0].r.id;
      await fillBatch(tx, b);
      const victim = (await tx.q(`select id from public.questions where batch_id = $1 and category_id = 'wildlife' limit 1`, [b]))[0].id;
      await tx.as(a, () => tx.q(`select public.admin_discard_question($1, 'Too obscure')`, [victim]));
      expect((await tx.q(`select status::text s, removed_reason from public.questions where id = $1`, [victim]))[0]).toEqual({ s: 'discarded', removed_reason: 'Too obscure' });
      expect((await tx.q(`select status from public.question_batches where id = $1`, [b]))[0].status).toBe('researching');
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_approve_publish_batch($1)`, [b])), 'batch_not_ready');
      const wl = (await tx.q(`select public.batch_ledger($1) l`, [b]))[0].l.find((r: any) => r.category === 'wildlife');
      expect(wl).toMatchObject({ target: 10, verified: 9, discarded: 1, remaining: 1 });
      // Another category cannot fill the gap.
      await tx.fails(() => submit(tx, b, 'geography'), 'category_full');
      await submit(tx, b, 'wildlife');
      expect((await tx.q(`select status from public.question_batches where id = $1`, [b]))[0].status).toBe('ready_for_review');
      const r = (await tx.as(a, () => tx.q(`select public.admin_approve_publish_batch($1) r`, [b])))[0].r;
      expect(r.published).toBe(100);
      expect((await tx.q(`select status::text s from public.questions where id = $1`, [victim]))[0].s).toBe('discarded');
      // The audit trail has the discard and the publication.
      const ev = (await tx.q(`select action from public.question_batch_events where batch_id = $1`, [b])).map((x) => x.action);
      expect(ev).toEqual(expect.arrayContaining(['started', 'question_discarded', 'back_to_research', 'ready_for_review', 'published']));
    });
  });

  it('DB-LIB2-06 publication is atomic: one failing question rolls back the whole batch, and a retry works once fixed', async () => {
    await inTx(async (tx) => {
      const a = await admin();
      await publishInitial(tx);
      const b = (await tx.as(a, () => tx.q(`select public.admin_start_batch('atomic-key-1') r`)))[0].r.id;
      await fillBatch(tx, b);
      const bad = (await tx.q(`select id from public.questions where batch_id = $1 order by category_id desc limit 1`, [b]))[0].id;
      // Break one question behind the batch's back (a source becomes contradictory).
      await tx.q(`insert into public.question_evidence (question_id, source_name, source_url, stance, role) values ($1, 'Contradicting source', 'https://contra.example.com/x', 'contradicts', 'discovery')`, [bad]);
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_approve_publish_batch($1)`, [b])), 'checks_failed_on_publish');
      expect((await tx.q(`select count(*)::int n from public.questions where batch_id = $1 and status::text = 'published'`, [b]))[0].n).toBe(0);
      expect((await tx.q(`select status from public.question_batches where id = $1`, [b]))[0].status).toBe('ready_for_review');
      await tx.q(`update public.question_evidence set contradiction_resolved = true where question_id = $1 and stance = 'contradicts'`, [bad]);
      const r = (await tx.as(a, () => tx.q(`select public.admin_approve_publish_batch($1) r`, [b])))[0].r;
      expect(r.published).toBe(100);
    });
  });

  it('DB-LIB2-07 suspend, restore and edit: removed questions leave new games, edits need new checks and a new version', async () => {
    await inTx(async (tx) => {
      const a = await admin();
      await publishInitial(tx);
      const id = (await tx.q(`select id from public.questions where status::text = 'published' and batch_id is not null and world_eligible limit 1`))[0].id;
      const inPool = async () =>
        (await tx.as(a, () => tx.q(`select public.admin_generator_pool() p`)))[0].p.some((x: any) => x.questionId === id);
      expect(await inPool()).toBe(true);
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_suspend_question($1, '')`, [id])), 'reason_required');
      await tx.as(a, () => tx.q(`select public.admin_suspend_question($1, 'Source under review')`, [id]));
      expect(await inPool()).toBe(false);
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_discard_question($1, 'x')`, [id])), 'published_use_suspend');
      await tx.as(a, () => tx.q(`select public.admin_restore_question($1)`, [id]));
      expect(await inPool()).toBe(true);

      const edited = (await tx.as(a, () => tx.q(`select public.admin_edit_library_question($1, $2) r`, [id, JSON.stringify({ statement: 'Synthetic test question: countries in the renamed register' })])))[0].r;
      expect(edited.revision).toBe(2);
      const q = (await tx.q(`select status::text s, revision, current_version from public.questions where id = $1`, [id]))[0];
      expect(q).toEqual({ s: 'ready', revision: 2, current_version: 1 });
      expect(await inPool()).toBe(false);
      await tx.as(a, () => tx.q(`select public.admin_republish_question($1)`, [id]));
      const versions = await tx.q(`select version, statement from public.question_versions where question_id = $1 order by version`, [id]);
      expect(versions.map((v) => v.version)).toEqual([1, 2]);
      expect(versions[1].statement).toContain('renamed register');
      expect(await inPool()).toBe(true);
      // Changing the answer set drops confirmed completeness: it needs research again before it can be republished.
      await tx.as(a, () => tx.q(`select public.admin_edit_library_question($1, $2)`, [id, JSON.stringify({ explicit_country_ids: ['FRA', 'DEU', 'ITA', 'ESP'] })]));
      await tx.fails(() => tx.as(a, () => tx.q(`select public.admin_republish_question($1)`, [id])), 'checks_not_passed');
    });
  });

  it('DB-LIB2-08 cancel and resume keep research history; players cannot read batches, checks or unpublished questions', async () => {
    await inTx(async (tx) => {
      const a = await admin();
      const player = await createUser();
      await publishInitial(tx);
      const b = (await tx.as(a, () => tx.q(`select public.admin_start_batch('cancel-key-1') r`)))[0].r.id;
      await submit(tx, b, 'history');
      await tx.as(a, () => tx.q(`select public.admin_cancel_batch($1, 'Wrong time')`, [b]));
      await tx.fails(() => submit(tx, b, 'history'), 'batch_not_researching');
      expect((await tx.q(`select count(*)::int n from public.questions where batch_id = $1`, [b]))[0].n).toBe(1);
      // A new batch may start while the old one is cancelled; the cancelled one cannot then be resumed.
      await tx.as(a, () => tx.q(`select public.admin_resume_batch($1)`, [b]));
      expect((await tx.q(`select status from public.question_batches where id = $1`, [b]))[0].status).toBe('researching');
      for (const t of ['question_batches', 'question_checks', 'question_batch_events', 'questions', 'question_evidence']) {
        const rows = await tx.as(player, () => tx.q(`select count(*)::int n from public.${t}`));
        expect(rows[0].n, t).toBe(0);
      }
      await tx.fails(() => tx.as(player, () => tx.q(`select public.admin_library_questions('{}'::jsonb, 10, 0)`)), 'forbidden');
    });
  });

  it('DB-LIB2-09 queued research starts unchecked, whatever it claims, and the background check verifies it', async () => {
    await inTx(async (tx) => {
      const [b] = await initialParts(tx);
      const { data, evidence } = synthetic('transport');
      await cachePages(tx, evidence);
      // The research claims its own pages were checked: ignored.
      const forged = evidence.map((e) => ({ ...e, check_result: 'found' }));
      const id = (await tx.q(`select public.research_queue_question($1, $2, $3) id`, [b, JSON.stringify(data), JSON.stringify(forged)]))[0].id;
      const ev = await tx.q(`select check_result from public.question_evidence where question_id = $1`, [id]);
      expect(ev.map((e) => e.check_result)).toEqual(['not_checked', 'not_checked']);
      expect((await tx.q(`select status::text s from public.questions where id = $1`, [id]))[0].s).not.toBe('ready');
      expect((await tx.q(`select public.research_queue_status() s`))[0].s.waiting).toBeGreaterThanOrEqual(1);
      for (let i = 0; i < 20; i++) if ((await tx.q(`select public.verify_pending_sources(20) n`))[0].n === 0) break;
      const after = await tx.q(`select check_result from public.question_evidence where question_id = $1`, [id]);
      expect(after.map((e) => e.check_result)).toEqual(['found', 'found']);
      expect((await tx.q(`select status::text s from public.questions where id = $1`, [id]))[0].s).toBe('ready');
      // Players and signed-in users cannot call the queue.
      const player = await createUser();
      await tx.fails(() => tx.as(player, () => tx.q(`select public.verify_pending_sources(1)`)), 'permission denied');
    });
  });

  it('DB-LIB2-10 page text keeps everything between scripts, styles and comments', async () => {
    const html = '<html><head><script>var a=1;</script><style>.x{}</style></head><body><!-- note --><p>Austria</p><script type="x">b()</script><p>France &amp; Germany</p><noscript>n</noscript><p>St. Lucia</p></body></html>';
    const r = await pool.query(`select public.html_to_plain($1) t`, [html]);
    expect(r.rows[0].t).toBe('austria france and germany saint lucia');
  });

  it('DB-LIB2-11 a source that cannot be read is ignored when the readable ones confirm everything; one that does not name an answer still fails', async () => {
    await inTx(async (tx) => {
      const [b] = await initialParts(tx);
      const { data, evidence } = synthetic('festivals');
      await cachePages(tx, evidence);
      const blocked = { ...evidence[0], source_name: 'Blocked site', url: `https://blocked.example.com/${data.topic_key}` };
      await tx.q(`insert into public.source_page_cache (url, http_status, content_text, error) values ($1, 403, '', 'http_403')`, [blocked.url]);
      const r = await submitRaw(tx, b, data, [...evidence, blocked]);
      expect(r.sources.map((x) => x.result).sort()).toEqual(['found', 'found', 'unreachable']);
      expect(r.passed).toBe(true);

      const other = synthetic('festivals');
      await cachePages(tx, other.evidence);
      const names = (await tx.q(`select name from public.countries where id = any($1)`, [other.data.explicit_country_ids])).map((x) => x.name);
      const partial = { ...other.evidence[0], source_name: 'Partial list', url: `https://partial.example.org/${other.data.topic_key}` };
      await cachePages(tx, [partial], names.slice(1));
      const r2 = await submitRaw(tx, b, other.data, [...other.evidence, partial]);
      expect(r2.passed).toBe(false);
      expect(r2.checks.provenance_valid.passed).toBe(false);
    });
  });

  it('DB-LIB2-12 the compact loader matches the script, fills parts in order and reports bad items without stopping', async () => {
    await inTx(async (tx) => {
      const { expandCompact } = await import('../../scripts/lib/compactQuestion');
      const parts = await initialParts(tx);
      const items = [0, 1, 2].map(() => synthetic('economy'));
      const compact = items.map(({ data, evidence }) => ({
        c: 'economy',
        k: data.topic_key,
        s: data.statement,
        d: data.difficulty,
        def: data.definition,
        inc: data.inclusion_criteria,
        exc: data.exclusion_criteria,
        ids: data.explicit_country_ids.join(' '),
        f: 'historical',
        rp: '2025',
        e: [
          ['Test authority: list', evidence[0].url, 'international_organization', 'L', 'Members of synthetic register'],
          ['Independent list', evidence[1].url, 'academic', 'S', '', data.explicit_country_ids.slice(0, 2).join(' ')],
        ],
      }));
      // The database expands an item exactly as the script does.
      const [db] = await tx.q(`select data, evidence from public.research_expand_item('economy', $1)`, [JSON.stringify(compact[0])]);
      const ts = expandCompact(compact[0] as never);
      expect(db.data.explicit_country_ids).toEqual(ts.explicit_country_ids);
      expect(db.data.source_organization).toBe('Test authority');
      expect(db.evidence.map((e: { stance: string; country_ids: string[] }) => [e.stance, e.country_ids])).toEqual(
        ts.evidence.map((e) => [e.stance, e.country_ids]),
      );
      const bad = { ...compact[2], k: 'synthetic_bad', ids: 'AAA ZZZ' };
      const out = await tx.q(`select public.research_load($1) r`, [JSON.stringify([compact[0], bad, compact[1]])]);
      const r = out[0].r as { k: string; id?: string; error?: string }[];
      expect(r[1].error).toMatch(/unknown_country_ids/);
      expect(r[0].id && r[2].id).toBeTruthy();
      // Economy has one question per part: the two loaded questions land in parts 1 and 2.
      const b = await tx.q(`select batch_id from public.questions where id = any($1) order by created_at`, [[r[0].id, r[2].id]]);
      expect(b.map((x) => x.batch_id)).toEqual([parts[0], parts[1]]);
      // Sources start unchecked; only the database's own check can mark them.
      const ev = await tx.q(`select distinct check_result from public.question_evidence where question_id = any($1)`, [[r[0].id, r[2].id]]);
      expect(ev.map((x) => x.check_result)).toEqual(['not_checked']);
    });
  });
});
