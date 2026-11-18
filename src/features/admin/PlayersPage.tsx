import { useQuery } from '@tanstack/react-query';
import { Badge, ErrorBox, PageSpinner } from '@/components/ui';
import { adminApi } from './adminApi';
import { H1, Table } from './common';

interface P { display_name: string; user_ref: string; language: string; timezone: string; created_at: string; attempts: number; wins: number; losses: number; avg_score: number | null; last_played: string | null; is_admin: boolean }

export function PlayersPage() {
  const q = useQuery({ queryKey: ['admin', 'players'], queryFn: () => adminApi.players(300) });
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const rows = (q.data ?? []) as unknown as P[];
  return (
    <div className="space-y-4">
      <H1>Players</H1>
      <p className="text-xs text-[var(--muted)]">Email addresses are not shown here. Ref = first 8 characters of the user id.</p>
      <Table head={['Name', 'Ref', 'Lang', 'Timezone', 'Played', 'Won', 'Lost', 'Avg', 'Last played']}>
        {rows.map((p) => (
          <tr key={p.user_ref}>
            <td>{p.display_name} {p.is_admin && <Badge tone="accent">admin</Badge>}</td>
            <td className="font-mono text-xs">{p.user_ref}</td>
            <td>{p.language}</td>
            <td className="text-xs">{p.timezone}</td>
            <td className="tabular-nums">{p.attempts}</td>
            <td className="tabular-nums">{p.wins}</td>
            <td className="tabular-nums">{p.losses}</td>
            <td className="tabular-nums">{p.avg_score ?? '—'}</td>
            <td className="text-xs">{p.last_played ? new Date(p.last_played).toLocaleString() : '—'}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
