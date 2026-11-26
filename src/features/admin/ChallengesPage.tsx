import { statementForRound } from '@/lib/statementCount';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { adminApi } from './adminApi';
import { errText, H1, inputCls, Msg, Table } from './common';

export function ChallengesPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'challenges'], queryFn: adminApi.challenges });
  const [open, setOpen] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const rows = (q.data ?? []).filter((r) => !status || r.status === status);
  const act = async (id: string, s: string) => {
    try {
      await adminApi.setChallengeStatus(id, s);
      setMsg({ ok: true, text: `Challenge ${s}` });
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };
  return (
    <div className="space-y-4">
      <H1>Challenges</H1>
      <div className="flex gap-2">
        <select className={`${inputCls} max-w-[200px]`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          {['validated', 'published', 'unpublished', 'archived'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <span className="self-center text-xs text-[var(--muted)]">{rows.length} challenges</span>
      </div>
      <p className="text-xs text-[var(--muted)]">Continent challenges go live when you press Publish; players get a random published one for their continent. World challenges go live through the Schedule page: add them to a date, then press Publish day.</p>
      <Msg m={msg} />
      <Table head={['Created', 'Mode', 'Hidden', 'Pool', 'Rounds', 'Status', '']}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="text-xs">{new Date(r.created_at).toLocaleDateString()}</td>
            <td>{r.mode === 'world' ? 'World' : r.continent}</td>
            <td>{countryName(r.hidden_country_id, 'en')}</td>
            <td className="tabular-nums">{r.initial_country_ids.length}</td>
            <td className="tabular-nums">{r.round_count}</td>
            <td><Badge tone={r.status === 'published' ? 'good' : r.status === 'archived' ? 'bad' : 'neutral'}>{r.status}</Badge></td>
            <td className="whitespace-nowrap">
              <Button size="sm" variant="ghost" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Hide' : 'Rounds'}</Button>
              {r.mode === 'continent' && (r.status === 'validated' || r.status === 'unpublished') && (
                <Button size="sm" onClick={() => act(r.id, 'published')} data-testid="challenge-publish">Publish</Button>
              )}
              {r.mode === 'continent' && r.status === 'published' && (
                <Button size="sm" variant="ghost" onClick={() => act(r.id, 'unpublished')} data-testid="challenge-unpublish">Unpublish</Button>
              )}
              {r.status !== 'archived' && <Button size="sm" variant="ghost" onClick={() => act(r.id, 'archived')}>Archive</Button>}
            </td>
          </tr>
        ))}
      </Table>
      {open && <Rounds id={open} />}
    </div>
  );
}

function Rounds({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['admin', 'rounds', id], queryFn: () => adminApi.challengeRounds(id) });
  if (q.isLoading) return <PageSpinner />;
  return (
    <Card>
      <h2 className="mb-2 font-bold">Rounds · {id}</h2>
      <ol className="space-y-1 text-sm">
        {(q.data ?? []).map((r) => (
          <li key={r.round_no}>
            <strong>{r.round_no}.</strong> {statementForRound(r.question_versions.statement, r.eliminated_ids.length)} <span className="text-xs text-[var(--muted)]">(d{r.question_versions.difficulty}, {r.active_before.length} → {r.active_before.length - r.eliminated_ids.length})</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
