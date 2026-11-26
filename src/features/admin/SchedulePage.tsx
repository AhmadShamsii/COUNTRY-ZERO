import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { addDays } from '@/lib/engine/progression';
import { adminApi } from './adminApi';
import { errText, H1, inputCls, Labeled, Msg } from './common';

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

  useEffect(() => {
    const s = ['', '', ''];
    for (const x of day?.schedule_slots ?? []) s[x.slot - 1] = x.challenge_id;
    setSlots(s);
    setNotes(day?.notes ?? '');
  }, [day, date]);

  // Every date each challenge is on (a challenge can sit on one date at most; the DB enforces it).
  const scheduledOn = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of placed.data ?? []) m.set(x.challenge_id, x.schedule_date);
    return m;
  }, [placed.data]);
  // Only World challenges go on the daily schedule.
  const options = (chal.data ?? []).filter((c) => c.mode === 'world' && c.status !== 'archived');
  const label = (id: string) => {
    const c = chal.data?.find((x) => x.id === id);
    if (!c) return id.slice(0, 8);
    const on = scheduledOn.get(id);
    const tag = !on ? '🆕 NEW' : on === date ? `on this date` : `already on ${on}`;
    return `${tag} · ${c.round_count}r · hidden ${countryName(c.hidden_country_id, 'en')} · ${c.id.slice(0, 8)}`;
  };
  const usedHere = (id: string, i: number) => slots.some((x, j) => j !== i && x === id);
  const takenElsewhere = (id: string) => {
    const on = scheduledOn.get(id);
    return !!on && on !== date;
  };
  const sorted = [...options].sort((a, b) => Number(scheduledOn.has(a.id)) - Number(scheduledOn.has(b.id)));
  const newCount = options.filter((c) => !scheduledOn.has(c.id)).length;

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
            <select className={inputCls} value={slots[i]} disabled={published} onChange={(e) => setSlots((s) => s.map((x, j) => (j === i ? e.target.value : x)))}>
              <option value="">— empty —</option>
              {slots[i] && !options.some((o) => o.id === slots[i]) && <option value={slots[i]}>{label(slots[i])}</option>}
              {sorted.map((c) => (
                <option key={c.id} value={c.id} disabled={c.id !== slots[i] && (takenElsewhere(c.id) || usedHere(c.id, i))}>{label(c.id)}</option>
              ))}
            </select>
            {slots[i] && (
              <span className="mt-1 flex gap-2 text-xs">
                {scheduledOn.get(slots[i]) ? (
                  <Badge tone="neutral">Scheduled {scheduledOn.get(slots[i]) === date ? 'on this date' : `on ${scheduledOn.get(slots[i])}`}</Badge>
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
        <p className="text-xs text-[var(--muted)]">Only World challenges are listed. {newCount} have never been scheduled (marked NEW, listed first). A challenge already on another date shows that date and can't be picked again.</p>
        <p className="text-xs text-[var(--muted)]">Up to three challenges per date. A published day cannot be edited; unpublishing is blocked once players have started it.</p>
        <Msg m={msg} />
      </Card>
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
