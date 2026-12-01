import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { addDays } from '@/lib/engine/progression';
import { adminApi } from './adminApi';
import { statementForRound } from '@/lib/statementCount';
import { errText, fmtDate, H1, inputCls, Labeled, Msg, Tabs } from './common';

const todayUtc = () => new Date().toISOString().slice(0, 10);

export function SchedulePage() {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [date, setDate] = useState(params.get('date') ?? todayUtc());
  const from = addDays(todayUtc(), -7);
  const to = addDays(todayUtc(), 30);
  const days = useQuery({ queryKey: ['admin', 'schedule', from, to], queryFn: () => adminApi.scheduleDays(from, to) });
  const chal = useQuery({ queryKey: ['admin', 'challenges'], queryFn: adminApi.challenges });
  const placed = useQuery({ queryKey: ['admin', 'scheduled-slots'], queryFn: adminApi.scheduledSlots });
  const day = days.data?.find((d) => d.schedule_date === date);
  const [slots, setSlots] = useState<string[]>(['', '', '']);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [shown, setShown] = useState(0);

  // A repeat of a challenge is stored as a copy pointing at the original (reused_from); the picker works with originals.
  const rootOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of chal.data ?? []) m.set(c.id, c.reused_from ?? c.id);
    return (id: string) => m.get(id) ?? id;
  }, [chal.data]);

  useEffect(() => {
    const s = ['', '', ''];
    for (const x of day?.schedule_slots ?? []) s[x.slot - 1] = rootOf(x.challenge_id);
    setSlots(s);
    setNotes(day?.notes ?? '');
  }, [day, date, rootOf]);

  // Every date each original challenge (or a repeat of it) is on, and how many of those days are published.
  const uses = useMemo(() => {
    const m = new Map<string, { dates: string[]; published: number }>();
    for (const x of placed.data ?? []) {
      const r = rootOf(x.challenge_id);
      const u = m.get(r) ?? { dates: [], published: 0 };
      u.dates.push(x.schedule_date);
      if (x.schedule_days?.status === 'published') u.published += 1;
      m.set(r, u);
    }
    return m;
  }, [placed.data, rootOf]);
  // Only World challenges go on the daily schedule.
  const options = (chal.data ?? []).filter((c) => c.mode === 'world' && c.status !== 'archived' && !c.reused_from);
  const label = (id: string) => {
    const c = chal.data?.find((x) => x.id === id);
    if (!c) return id.slice(0, 8);
    const u = uses.get(id);
    const others = (u?.dates ?? []).filter((d) => d !== date);
    const tag = !u
      ? '🆕 NEW'
      : [`published ${u.published}×`, u.dates.includes(date) ? 'on this date' : '', others.length ? `last ${others[others.length - 1]}` : ''].filter(Boolean).join(' · ');
    return `${tag} · ${c.round_count}r · hidden ${countryName(c.hidden_country_id, 'en')} · ${c.id.slice(0, 8)}`;
  };
  const usedHere = (id: string, i: number) => slots.some((x, j) => j !== i && x === id);
  // NEW first, then the least-published ones.
  const sorted = [...options].sort((a, b) => {
    const ua = uses.get(a.id), ub = uses.get(b.id);
    return Number(!!ua) - Number(!!ub) || (ua?.published ?? 0) - (ub?.published ?? 0) || (ua?.dates.length ?? 0) - (ub?.dates.length ?? 0);
  });
  const newCount = options.filter((c) => !uses.has(c.id)).length;

  const run = async (text: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      setMsg({ ok: true, text });
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };
  const published = day?.status === 'published';

  return (
    <div className="space-y-5">
      <H1>Schedule</H1>
      <Card className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <Labeled label="Date">
            <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
          </Labeled>
          {day && <Badge tone={published ? 'good' : 'warn'}>{day.status}</Badge>}
        </div>
        {[0, 1, 2].map((i) => (
          <Labeled key={i} label={`Challenge ${i + 1}`}>
            <select className={inputCls} value={slots[i]} disabled={published} onFocus={() => slots[i] && setShown(i)} onChange={(e) => { setSlots((s) => s.map((x, j) => (j === i ? e.target.value : x))); if (e.target.value) setShown(i); }}>
              <option value="">— empty —</option>
              {slots[i] && !options.some((o) => o.id === slots[i]) && <option value={slots[i]}>{label(slots[i])}</option>}
              {sorted.map((c) => (
                <option key={c.id} value={c.id} disabled={c.id !== slots[i] && usedHere(c.id, i)}>{label(c.id)}</option>
              ))}
            </select>
            {slots[i] && (
              <span className="mt-1 flex gap-2 text-xs">
                {uses.get(slots[i]) ? (
                  <Badge tone="neutral">Published {uses.get(slots[i])!.published}× · on {uses.get(slots[i])!.dates.join(', ')}</Badge>
                ) : (
                  <Badge tone="good">New</Badge>
                )}
              </span>
            )}
          </Labeled>
        ))}
        <Labeled label="Notes">
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={published} />
        </Labeled>
        <div className="flex flex-wrap gap-2">
          <Button disabled={published} onClick={() => run('Schedule saved', () => adminApi.setSchedule(date, slots.filter(Boolean), notes))}>Save draft</Button>
          <Button variant="secondary" disabled={published || !day} onClick={() => run('Schedule published', () => adminApi.publishSchedule(date))}>Publish day</Button>
          <Button variant="danger" disabled={!published} onClick={() => run('Schedule unpublished', () => adminApi.unpublishSchedule(date))}>Unpublish</Button>
        </div>
        <p className="text-xs text-[var(--muted)]">Only World challenges are listed. {newCount} have never been scheduled (marked NEW, listed first). Used ones show how many times they've been published and can be picked again for a new date (they're listed after NEW, least used first).</p>
        <p className="text-xs text-[var(--muted)]">Up to three challenges per date. A published day cannot be edited; unpublishing is blocked once players have started it.</p>
        <Msg m={msg} />
      </Card>
      <SelectedDetails slots={slots} shown={slots[shown] ? shown : slots.findIndex(Boolean)} onShow={setShown} uses={uses} />
      <Card>
        <h2 className="mb-2 font-bold">Next 30 days</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {(days.data ?? []).map((d) => (
            <li key={d.schedule_date}>
              <button type="button" className="hover:underline" onClick={() => setDate(d.schedule_date)}>{d.schedule_date}</button>{' '}
              <span className={d.status === 'published' ? 'text-[var(--teal)]' : 'text-[var(--gold)]'}>{d.status}</span> · {d.schedule_slots.length}/3
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

type Uses = Map<string, { dates: string[]; published: number }>;

/** Details of the challenge picked in a slot: summary plus every round, so the admin can check it before scheduling. */
function SelectedDetails({ slots, shown, onShow, uses }: { slots: string[]; shown: number; onShow: (i: number) => void; uses: Uses }) {
  if (shown < 0) return null;
  const filled = slots.map((id, i) => [String(i), id] as const).filter(([, id]) => id);
  return (
    <Card data-testid="schedule-challenge-details">
      <h2 className="mb-2 font-bold">Selected challenge details</h2>
      {filled.length > 1 && (
        <Tabs value={String(shown)} onChange={(v) => onShow(Number(v))} items={filled.map(([i]) => [i, `Challenge ${Number(i) + 1}`] as [string, string])} />
      )}
      <ChallengeDetails id={slots[shown]} uses={uses.get(slots[shown])} />
    </Card>
  );
}

function ChallengeDetails({ id, uses }: { id: string; uses?: { dates: string[]; published: number } }) {
  const chal = useQuery({ queryKey: ['admin', 'challenges'], queryFn: adminApi.challenges });
  const plays = useQuery({ queryKey: ['admin', 'challenge-plays'], queryFn: adminApi.challengePlays });
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const rounds = useQuery({ queryKey: ['admin', 'rounds', id], queryFn: () => adminApi.challengeRounds(id) });
  const c = chal.data?.find((x) => x.id === id);
  if (!c) return <p className="text-sm text-[var(--muted)]">Loading…</p>;
  // Repeats are stored as copies (reused_from = original), so add their plays to the original's.
  const copies = new Set((chal.data ?? []).filter((x) => x.id === id || x.reused_from === id).map((x) => x.id));
  const p = (plays.data ?? [])
    .filter((x) => copies.has(x.challenge_id))
    .reduce<{ plays: number; players: number; finished: number } | undefined>((a, x) => ({ plays: (a?.plays ?? 0) + x.plays, players: (a?.players ?? 0) + x.players, finished: (a?.finished ?? 0) + x.finished }), undefined);
  const catName = (cid: string | null) => (cid && cats.data?.find((x) => x.id === cid)?.name) || cid || '—';
  const names = (ids: string[]) => ids.map((x) => countryName(x, 'en')).sort().join(', ');
  const facts: [string, string][] = [
    ['Hidden country', countryName(c.hidden_country_id, 'en')],
    ['Rounds', String(c.round_count)],
    ['Starting countries', String(c.initial_country_ids.length)],
    ['Status', c.status],
    ['Score', c.score == null ? '—' : String(c.score)],
    ['Created', fmtDate(c.created_at)],
    ['Published', uses ? `${uses.published}× · ${uses.dates.join(', ')}` : 'New, never scheduled'],
    ['Plays', p ? `${p.plays} games · ${p.players} players · ${p.finished} finished` : '0'],
  ];
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {facts.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-fg/15 p-2">
            <dt className="text-xs text-[var(--muted)]">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-[var(--muted)]">ID {c.id}{c.seed != null && ` · seed ${c.seed}`}</p>
      {rounds.isLoading ? (
        <p className="text-sm text-[var(--muted)]">Loading rounds…</p>
      ) : (
        <ol className="space-y-2 text-sm">
          {(rounds.data ?? []).map((r) => {
            const left = r.active_before.filter((x) => !r.eliminated_ids.includes(x));
            return (
              <li key={r.round_no} className="rounded-lg border border-fg/15 p-2">
                <div>
                  <strong>Round {r.round_no}.</strong> {statementForRound(r.question_versions.statement, r.eliminated_ids.length)}
                </div>
                <div className="text-xs text-[var(--muted)]">
                  {catName(r.question_versions.category_id)} · difficulty {r.question_versions.difficulty} · {r.active_before.length} → {left.length} countries
                </div>
                <div className="mt-1 text-xs"><span className="font-semibold text-[var(--danger)]">Eliminated ({r.eliminated_ids.length}):</span> {names(r.eliminated_ids) || '—'}</div>
                {left.length <= 15 && <div className="mt-1 text-xs"><span className="font-semibold text-[var(--teal)]">Left ({left.length}):</span> {names(left)}</div>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
