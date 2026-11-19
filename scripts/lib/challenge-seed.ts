/**
 * Reads supabase/seed-challenges.sql (written by scripts/generate-challenges.ts) back into a compact form
 * for the hosted SQL files: scheduled days (offset from current_date, challenges in slot order) and the
 * unscheduled Continents pool. Each challenge is [mode, continent, hidden, seed, generatorVersion, score, "q1 q2 ..."].
 */
import { readFileSync } from 'node:fs';

export type CompactChallenge = [string, string | null, string, string, string, number, string];
export interface ParsedSeed {
  days: [number, CompactChallenge[]][];
  pool: CompactChallenge[];
}

export function parseChallengeSeed(file: string): ParsedSeed {
  const sql = readFileSync(file, 'utf8');
  const days: [number, CompactChallenge[]][] = [];
  const pool: CompactChallenge[] = [];
  let cur: [number, CompactChallenge[]] | null = null;
  for (const line of sql.split('\n')) {
    const d = line.match(/d := current_date \+ \((-?\d+)\);/);
    if (d) {
      cur = [Number(d[1]), []];
      days.push(cur);
      continue;
    }
    const m = line.match(
      /'mode', '(\w+)', 'continent', (?:'(\w+)'|null), 'hidden_country_id', '(\w+)', 'seed', '([^']+)', 'generator_version', '([^']+)', 'score', ([-\d.e]+), 'question_version_ids', jsonb_build_array\((.*)\)\), null\);/,
    );
    if (!m) continue;
    const keys = [...m[7].matchAll(/q\.seed_key = '([^']+)'/g)].map((x) => x[1]);
    const c: CompactChallenge = [m[1], m[2] ?? null, m[3], m[4], m[5], Number(m[6]), keys.join(' ')];
    if (m[4].startsWith('pool-')) pool.push(c);
    else if (cur) cur[1].push(c);
  }
  return { days, pool };
}

/** Wraps a JSON payload in a dollar-quoted literal that the Supabase SQL Editor handles. */
export function dollarJson(v: unknown): string {
  const s = JSON.stringify(v);
  const tag = '$' + 'j' + '$';
  if (s.includes(tag)) throw new Error('payload contains delimiter');
  return `${tag}${s}${tag}::jsonb`;
}

/** SQL expression that saves one compact challenge (inside a plpgsql block with `c jsonb` in scope). */
export const SAVE_CHALLENGE = `public.save_challenge_internal(jsonb_build_object('mode', c->>0, 'continent', c->>1, 'hidden_country_id', c->>2, 'seed', c->>3, 'generator_version', c->>4, 'score', (c->>5)::numeric,
        'question_version_ids', (select jsonb_agg(v.id order by k.o) from unnest(string_to_array(c->>6, ' ')) with ordinality k(key, o)
          join public.questions q on q.seed_key = k.key join public.question_versions v on v.question_id = q.id and v.version = q.current_version)), null)`;

/** Saves and publishes the Continents pool; skips challenges whose seed already exists (safe to re-run). */
export function poolSql(pool: CompactChallenge[]): string {
  return `do $do$
declare p jsonb := ${dollarJson(pool)}; c jsonb; v_id uuid;
begin
  for c in select * from jsonb_array_elements(p) loop
    if exists (select 1 from public.challenges where seed = c->>3) then continue; end if;
    v_id := ${SAVE_CHALLENGE};
    update public.challenges set status = 'published', published_at = now() where id = v_id;
  end loop;
end $do$;`;
}

/**
 * Schedules the generated World days. For a fresh database every day is filled. With `replace`, days that
 * already have a schedule but no attempts are rebuilt (old slots removed); days with attempts are kept as they are.
 */
export function scheduleSql(days: [number, CompactChallenge[]][], replace: boolean): string {
  return `do $do$
declare p jsonb := ${dollarJson(days)}; d jsonb; c jsonb; v_date date; v_id uuid; v_slot int;
begin
  for d in select * from jsonb_array_elements(p) loop
    v_date := current_date + (d->>0)::int;
    insert into public.schedule_days (schedule_date, notes) values (v_date, 'Development schedule (generated)') on conflict do nothing;
    if exists (select 1 from public.attempts a join public.schedule_slots s on s.challenge_id = a.challenge_id where s.schedule_date = v_date) then continue; end if;
    if exists (select 1 from public.schedule_slots where schedule_date = v_date) then
      if not ${replace ? 'true' : 'false'} then continue; end if;
      delete from public.schedule_slots where schedule_date = v_date;
    end if;
    v_slot := 0;
    for c in select * from jsonb_array_elements(d->1) loop
      v_id := ${SAVE_CHALLENGE};
      v_slot := v_slot + 1;
      insert into public.schedule_slots (schedule_date, slot, challenge_id) values (v_date, v_slot, v_id);
    end loop;
    perform public.publish_schedule_internal(v_date);
  end loop;
end $do$;`;
}
