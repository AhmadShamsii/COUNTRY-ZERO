import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { addDays } from '@/lib/engine/progression';
import { adminApi } from './adminApi';
import { ChallengeDetails } from './ChallengeDetails';
import { errText, H1, inputCls, Labeled, Msg, Tabs } from './common';

const todayUtc = () => new Date().toISOString().slice(0, 10);

export function SchedulePage() {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [date, setDate] = useState(params.get('date') ?? todayUtc());
  const from = addDays(todayUtc(), -7);
  const to = addDays(todayUtc(), 30);
  const days = useQuery({ queryKey: ['admin', 'schedule', from, to], queryFn: () => adminApi.scheduleDays(from, to) });
  const dueList = useQuery({ queryKey: ['admin', 'schedule-due', from, addDays(todayUtc(), 60)], queryFn: () => adminApi.scheduleDue(from, addDays(todayUtc(), 60)) });
  const dueOf = (d: string) => dueList.data?.find((x) => x.date === d);
  const due = dueOf(date)?.due;
  const chal = useQuery({ queryKey: ['admin', 'challenges'], queryFn: adminApi.challenges });
  const placed = useQuery({ queryKey: ['admin', 'scheduled-slots'], queryFn: adminApi.scheduledSlots });
  const day = days.data?.find((d) => d.schedule_date === date);
  const [slots, setSlots] = useState<string[]>(['']);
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
    const s = [''];
    for (const x of day?.schedule_slots ?? []) if (x.slot === 1) s[0] = rootOf(x.challenge_id);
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
  // The puzzle due on the date (weekday rule) is listed; other challenges show under "Other" with a warning.
  const fits = (c: { mode: string; continent: string | null }) => !!due && c.mode === due.mode && (c.continent ?? null) === (due.continent ?? null);
  const options = (chal.data ?? []).filter((c) => c.status !== 'archived' && !c.reused_from);
  const label = (id: string) => {
    const c = chal.data?.find((x) => x.id === id);
    if (!c) return id.slice(0, 8);
    const u = uses.get(id);
    const others = (u?.dates ?? []).filter((d) => d !== date);
    const tag = !u
      ? '🆕 NEW'
      : [`published ${u.published}×`, u.dates.includes(date) ? 'on this date' : '', others.length ? `last ${others[others.length - 1]}` : ''].filter(Boolean).join(' · ');
    return `${tag} · ${placeName(c.mode, c.continent)} · ${c.round_count}r · hidden ${countryName(c.hidden_country_id, 'en')} · ${c.id.slice(0, 8)}`;
  };
  // NEW first, then the least-published ones.
  const sorted = [...options].sort((a, b) => {
    const ua = uses.get(a.id), ub = uses.get(b.id);
    return Number(!!ua) - Number(!!ub) || (ua?.published ?? 0) - (ub?.published ?? 0) || (ua?.dates.length ?? 0) - (ub?.dates.length ?? 0);
  });
  const newCount = options.filter((c) => fits(c) && !uses.has(c.id)).length;
  const picked = chal.data?.find((c) => c.id === slots[0]);
  const mismatch = !!picked && !!due && !fits(picked);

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
        {due && (
          <p className="text-sm" data-testid="schedule-due">
            Puzzle #{dueOf(date)?.puzzle_no} · due: <b>{dueText(due)}</b>
          </p>
        )}
        {[0].map((i) => (
          <Labeled key={i} label="Puzzle">
            <select className={inputCls} value={slots[i]} disabled={published} onChange={(e) => setSlots([e.target.value])}>
              <option value="">— empty (picks itself on the day) —</option>
              <optgroup label={due ? `Due: ${dueText(due)}` : 'Due'}>
                {sorted.filter(fits).map((c) => (
                  <option key={c.id} value={c.id}>{label(c.id)}</option>
                ))}
              </optgroup>
              <optgroup label="Other (does not match the weekday)">
                {sorted.filter((c) => !fits(c)).map((c) => (
                  <option key={c.id} value={c.id}>{label(c.id)}</option>
                ))}
              </optgroup>
            </select>
            {mismatch && (
              <span className="mt-1 block text-xs font-semibold text-[var(--danger)]" data-testid="schedule-mismatch">
                ⚠ This is {placeName(picked!.mode, picked!.continent)}, but {dueText(due!)} is due on this date.
              </span>
            )}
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
        <p className="text-xs text-[var(--muted)]">One puzzle per date. Weekly plan: Monday Europe, Tuesday Africa, Wednesday Asia, Thursday the Americas & Oceania, Friday and Saturday a mystery continent, Sunday per the sunday_mode setting. {newCount} due challenges have never been scheduled (NEW, listed first). A day left empty picks its own puzzle the first time a player opens the game that day.</p>
        <p className="text-xs text-[var(--muted)]">You can also fill the 7 days before launch so players have an archive on day one. A published day cannot be edited; unpublishing is blocked once players have started it.</p>
        <Msg m={msg} />
      </Card>
      <SelectedDetails slots={slots} shown={slots[shown] ? shown : slots.findIndex(Boolean)} onShow={setShown} uses={uses} />
      <Card>
        <h2 className="mb-2 font-bold">Next 30 days</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {(days.data ?? []).map((d) => (
            <li key={d.schedule_date}>
              <button type="button" className="hover:underline" onClick={() => setDate(d.schedule_date)}>{d.schedule_date}</button>{' '}
              <span className={d.status === 'published' ? 'text-[var(--teal)]' : 'text-[var(--gold)]'}>{d.status}</span>
              {dueOf(d.schedule_date) && <> · #{dueOf(d.schedule_date)!.puzzle_no} · {dueText(dueOf(d.schedule_date)!.due)}</>}
              {dueOf(d.schedule_date)?.mismatch && <span className="text-[var(--danger)]"> · ⚠ mismatch</span>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const PLACE: Record<string, string> = { europe: 'Europe', africa: 'Africa', asia: 'Asia', americas_oceania: 'Americas & Oceania' };
const placeName = (mode: string, continent: string | null) => (mode === 'world' ? 'World' : PLACE[continent ?? ''] ?? continent ?? '?');
const dueText = (d: { mode: string; continent: string | null; mystery: boolean }) => `${placeName(d.mode, d.continent)}${d.mystery ? ' (mystery)' : ''}`;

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
      <ChallengeDetails id={slots[shown]} uses={uses.get(slots[shown]) ?? null} />
    </Card>
  );
}
