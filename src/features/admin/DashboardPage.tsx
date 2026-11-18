import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ErrorBox, PageSpinner, Card } from '@/components/ui';
import { adminApi } from './adminApi';
import { H1, Stat } from './common';

export function DashboardPage() {
  const q = useQuery({ queryKey: ['admin', 'dashboard'], queryFn: adminApi.dashboard });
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
      <H1>Dashboard</H1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Published questions" value={d.published_questions} />
        <Stat label="Challenges" value={Object.values(d.challenges ?? {}).reduce((a, b) => a + b, 0)} />
        <Stat label="Published days" value={d.scheduled_days} />
        <Stat label="Players" value={d.players} />
        <Stat label="Attempts" value={d.attempts} />
        <Stat label="Generation failures" value={d.generation_failures} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-bold">Questions by status</h2>
          <ul className="space-y-1 text-sm">
            {Object.entries(d.questions ?? {}).map(([k, v]) => (
              <li key={k} className="flex justify-between">
                <span>{k}</span>
                <span className="tabular-nums">{v}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-2 font-bold">Upcoming schedule</h2>
          <ul className="space-y-1 text-sm">
            {d.upcoming_days.map((u) => (
              <li key={u.date} className="flex justify-between">
                <Link to={`/admin/schedule?date=${u.date}`} className="underline">
                  {u.date}
                </Link>
                <span className={u.status === 'published' ? 'text-[var(--teal)]' : 'text-[var(--gold)]'}>
                  {u.status} · {u.slots}/3
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
