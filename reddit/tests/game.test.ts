/** Plays generated daily puzzles end to end through the Reddit app's rules (run: npm test). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateChallenge, generateChallengeVaried } from '../../src/lib/engine/generator';
import { STARTING_POINTS } from '../../src/lib/engine/scoring';
import countries from '../../src/data/countries.json' with { type: 'json' };
import pool from '../src/server/data/pool.json' with { type: 'json' };
import { newAttempt, submit, view, GameError, type Puzzle } from '../src/shared/game';
import { dueOn } from '../src/server/dueOn';

const BY_VERSION = new Map((pool as any[]).map((q) => [q.versionId, q]));

function make(date: string): Puzzle {
  const due = dueOn(date, null);
  const input = { registry: countries as any, questions: pool as any, mode: due.mode, continent: due.continent, seed: `t-${date}`, usage: {}, recentHidden: [] };
  const t0 = Date.now();
  const r = due.mode === 'world' ? generateChallenge(input) : generateChallengeVaried(input);
  console.log(`${date} ${due.mode} ${due.continent ?? ''}: ${Date.now() - t0} ms`);
  assert.ok(r.ok, `generation failed for ${date}`);
  const s = r.snapshot;
  return {
    date, no: 1, mode: due.mode, continent: due.continent, mystery: due.mystery, startingPoints: STARTING_POINTS[due.mode], hidden: s.hiddenCountryId,
    initial: s.initialCountryIds, postId: null,
    rounds: s.rounds.map((x) => { const q = BY_VERSION.get(x.versionId); return { versionId: x.versionId, questionId: q.questionId, statement: q.statement, category: q.category, difficulty: q.difficulty, explanation: q.explanation, sourceName: q.sourceName, sourceUrl: q.sourceUrl, referencePeriod: q.referencePeriod, activeBefore: x.activeBefore, eliminated: x.eliminated }; }),
  };
}

// One date per weekday: Sunday 13 Dec 2026 is World, Monday Europe ... Saturday a mystery continent.
const DATES = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'];

test('a perfect game wins with every point kept, and nothing leaks before the end', () => {
  for (const date of DATES) {
    const p = make(date);
    let st = newAttempt(p);
    const first = view(p, st);
    assert.equal(first.hidden_country_id, null);
    assert.equal(first.status, 'in_progress');
    assert.equal(JSON.stringify(first).includes('"eliminated"'), false, 'no answers before a round is played');
    for (const [i, r] of p.rounds.entries()) {
      const res = submit(p, st, i + 1, r.eliminated);
      st = res.state;
      assert.equal(res.outcome.points_lost, 0);
    }
    const end = view(p, st);
    assert.equal(end.status, 'won', date);
    assert.equal(end.score, p.startingPoints);
    assert.equal(end.hidden_country_id, p.hidden);
  }
});

test('mistakes cost points, replays are idempotent, rules are enforced', () => {
  const p = make('2026-12-14');
  let st = newAttempt(p);
  const r1 = p.rounds[0]!;
  const wrong = r1.activeBefore.find((id) => !r1.eliminated.includes(id))!;
  const res = submit(p, st, 1, [...r1.eliminated.slice(1), wrong]);
  assert.equal(res.outcome.points_lost, 2);
  st = res.state;
  assert.equal(submit(p, st, 1, []).replayed, true);
  assert.throws(() => submit(p, st, 3, ['X']), GameError);
  assert.throws(() => submit(p, st, 2, ['NOT_ACTIVE']), /invalid_selection/);
  for (let i = 1; i < p.rounds.length - 1; i++) st = submit(p, st, i + 1, p.rounds[i]!.eliminated).state;
  const last = p.rounds.at(-1)!;
  assert.throws(() => submit(p, st, p.rounds.length, [last.activeBefore[0]!]), /final_must_leave_one/);
  const keepWrong = last.activeBefore.find((id) => id !== p.hidden)!;
  st = submit(p, st, p.rounds.length, last.activeBefore.filter((id) => id !== keepWrong)).state;
  const v = view(p, st);
  assert.equal(v.status, 'lost');
  assert.equal(v.end_reason, 'wrong_final_country');
  assert.equal(v.score, 0);
});

test('running out of points ends the game', () => {
  const p = make('2026-12-15');
  let st = newAttempt(p);
  let i = 0;
  while (view(p, st).status === 'in_progress' && i < p.rounds.length - 1) {
    const r = p.rounds[i]!;
    const wrong = r.activeBefore.filter((id) => !r.eliminated.includes(id) && id !== p.hidden);
    st = submit(p, st, i + 1, wrong.length ? wrong : r.activeBefore.slice(0, 1)).state;
    i++;
  }
  assert.equal(view(p, st).status, 'lost');
  assert.equal(view(p, st).end_reason, 'out_of_points');
});
