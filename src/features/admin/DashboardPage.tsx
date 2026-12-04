import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ErrorBox, PageSpinner, Card } from '@/components/ui';
import { adminApi } from './adminApi';
import { H1, Stat } from './common';
import { LibraryStats } from './LibraryStats';

const CONT: Record<string, string> = { asia: 'Asia', europe: 'Europe', africa: 'Africa', americas_oceania: 'Americas & Oceania' };
function place(d: { mode: string; continent: string | null; mystery?: boolean | null }) {
  if (d.mode === 'world') return 'World';
  const c = d.continent ? CONT[d.continent] ?? d.continent : 'Continent';
  return d.mystery ? `${c} (mystery)` : c;
}

export function DashboardPage() {
  const q = useQuery({ queryKey: ['admin', 'dashboard'], queryFn: adminApi.dashboard });
  const today = new Intl.DateTimeFormat('en-CA').format(new Date());
  const up = useQuery({ queryKey: ['admin', 'upcoming', today], queryFn: () => adminApi.upcomingDays(today) });
  const u = up.data;
  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data as {
    questions: Record<string, number> | null;
    published_questions: number;
    challenges: Record<string, number> | null;
    scheduled_days: number;
    upcoming_days: { date: string; status: string; slots: number }[];
    players: number;
    attempts: number;
    generation_failures: number;
  };
  return (
    <div className="space-y-6">
      <H1>Overview</H1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Published questions" value={d.published_questions} />
        <Stat label="Challenges" value={Object.values(d.challenges ?? {}).reduce((a, b) => a + b, 0)} />
        <Stat label="Days scheduled ahead" value={u ? u.scheduled_ahead : d.scheduled_days} />
        <Stat label="Players" value={d.players} />
        <Stat label="Attempts" value={d.attempts} />
        <Stat label="Generation failures" value={d.generation_failures} />
        {u && <Stat label="Scheduled through" value={u.last_scheduled ?? '—'} />}
        {u && <Stat label="Empty days (auto-filled)" value={u.gaps} />}
      </div>
      <LibraryStats />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="mb-1 font-bold">Upcoming schedule</h2>
          <p className="mb-2 text-xs text-[var(--muted)]">One puzzle a day. Mon Europe, Tue Africa, Wed Asia, Thu Americas & Oceania, Fri/Sat mystery continent, Sun World. An empty day is filled automatically by the daily job.</p>
          <ul className="space-y-1 text-sm">
            {(u?.days ?? []).map((x) => (
              <li key={x.date} className="flex justify-between gap-2">
                <Link to={`/admin/schedule?date=${x.date}`} className="underline">
                  {x.puzzle_no ? `#${x.puzzle_no} · ` : ''}
                  {new Date(`${x.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                </Link>
                <span className="text-[var(--muted)]">{place(x.due)}</span>
                <span className={x.scheduled ? 'text-[var(--teal)]' : 'text-[var(--gold)]'}>{x.scheduled ? 'scheduled' : 'empty'}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
