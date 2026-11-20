import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi } from './adminApi';
import { H1, inputCls, Stat } from './common';

interface A {
  registered_players: number; new_players: number; daily_active: { day: string; players: number }[]; challenge_starts: number; completed: number;
  completion_rate: number | null; win_rate: number | null; average_score: number | null; returning_players: number;
  language_distribution: Record<string, number>; acquisition_sources: Record<string, number>; events: Record<string, number>; sample_size_note: string;
}
const pct = (n: number | null) => (n == null ? '—' : `${Math.round(n * 1000) / 10}%`);

function Bars({ data }: { data: Record<string, number> }) {
  const max = Math.max(1, ...Object.values(data));
  return (
    <ul className="space-y-1.5 text-sm">
      {Object.entries(data).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
        <li key={k} className="grid grid-cols-[120px_1fr_48px] items-center gap-2">
          <span className="truncate">{k}</span>
          <span className="h-2 rounded-full bg-[var(--primary)]" style={{ width: `${(v / max) * 100}%` }} aria-hidden />
          <span className="text-end tabular-nums">{v}</span>
        </li>
      ))}
    </ul>
  );
}

export function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ['admin', 'analytics', days], queryFn: () => adminApi.analytics(days) });
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data as unknown as A;
  const dauMax = Math.max(1, ...a.daily_active.map((d) => d.players));
  return (
    <div className="space-y-5">
      <H1 actions={
        <select className={inputCls} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Window">
          {[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}
        </select>
      }>Analytics</H1>
      <p className="text-xs text-[var(--gold)]">{a.sample_size_note}</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Registered players" value={a.registered_players} />
        <Stat label="New players" value={a.new_players} />
        <Stat label="Returning players" value={a.returning_players} />
        <Stat label="Challenge starts" value={a.challenge_starts} />
        <Stat label="Completed" value={a.completed} />
        <Stat label="Completion rate" value={pct(a.completion_rate)} />
        <Stat label="Win rate" value={pct(a.win_rate)} />
        <Stat label="Average score" value={a.average_score ?? '—'} />
      </div>
      <Card>
        <h2 className="mb-3 font-bold">Daily active players</h2>
        <div className="flex h-32 items-end gap-1" role="img" aria-label="Daily active players chart">
          {a.daily_active.map((d) => (
            <div key={d.day} className="flex-1 rounded-t bg-[var(--teal)]" style={{ height: `${(d.players / dauMax) * 100}%` }} title={`${d.day}: ${d.players}`} />
          ))}
          {!a.daily_active.length && <p className="text-sm text-[var(--muted)]">No data</p>}
        </div>
      </Card>
      <div className="grid gap-4 md:grid-cols-3">
        <Card><h2 className="mb-3 font-bold">Languages</h2><Bars data={a.language_distribution} /></Card>
        <Card><h2 className="mb-3 font-bold">Acquisition</h2><Bars data={a.acquisition_sources} /></Card>
        <Card><h2 className="mb-3 font-bold">Events</h2><Bars data={a.events} /></Card>
      </div>
    </div>
  );
}
