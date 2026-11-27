import { statementForRound } from '@/lib/statementCount';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { countryName } from '@/features/countries/registry';
import { CONTINENT_GROUPS, type ContinentGroup } from '@/lib/engine/types';
import { adminApi } from './adminApi';
import { errText, H1, inputCls, Msg, Table } from './common';

export function ChallengesPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'challenges'], queryFn: adminApi.challenges });
  const plays = useQuery({ queryKey: ['admin', 'challenge-plays'], queryFn: adminApi.challengePlays });
  const [open, setOpen] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (q.isLoading) return <PageSpinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const playsById = new Map((plays.data ?? []).map((p) => [p.challenge_id, p]));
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
      <ChallengeStats all={q.data ?? []} plays={plays.data ?? []} />
      <p className="text-xs text-[var(--muted)]">Continent challenges go live when you press Publish; players get a random published one for their continent. World challenges go live through the Schedule page: add them to a date, then press Publish day.</p>
      <Msg m={msg} />
      <Table head={['Created', 'Mode', 'Hidden', 'Pool', 'Rounds', 'Plays', 'Status', '']}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="text-xs">{new Date(r.created_at).toLocaleDateString()}</td>
            <td>{r.mode === 'world' ? 'World' : r.continent}{r.reused_from && <span className="text-xs text-[var(--muted)]"> · repeat of {r.reused_from.slice(0, 8)}</span>}</td>
            <td>{countryName(r.hidden_country_id, 'en')}</td>
            <td className="tabular-nums">{r.initial_country_ids.length}</td>
            <td className="tabular-nums">{r.round_count}</td>
            <td className="tabular-nums">{playsById.get(r.id)?.plays ?? 0}</td>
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

const REGION_LABEL: Record<ContinentGroup, string> = { asia: 'Asia', europe: 'Europe', africa: 'Africa', americas_oceania: 'Americas & Oceania' };

type ChallengeRow = { id: string; mode: string; continent: string | null; hidden_country_id: string; status: string; reused_from: string | null };
type PlayRow = { challenge_id: string; plays: number; finished: number; players: number };

function ChallengeStats({ all, plays }: { all: ChallengeRow[]; plays: PlayRow[] }) {
  // Repeats of a World challenge are copies; count each original once if it or any repeat is published.
  const liveRoots = new Set(all.filter((c) => c.status === 'published').map((c) => c.reused_from ?? c.id));
  const pub = all.filter((c) => !c.reused_from && liveRoots.has(c.id));
  const tiles: [string, number][] = [
    ['World', pub.filter((c) => c.mode === 'world').length],
    ...CONTINENT_GROUPS.map((g): [string, number] => [REGION_LABEL[g], pub.filter((c) => c.mode === 'continent' && c.continent === g).length]),
  ];
  const byId = new Map(all.map((c) => [c.id, c]));
  const top = [...plays].filter((p) => p.plays > 0 && byId.has(p.challenge_id)).sort((a, b) => b.plays - a.plays || b.players - a.players).slice(0, 5);
  const name = (c: ChallengeRow) => `${c.mode === 'world' ? 'World' : REGION_LABEL[c.continent as ContinentGroup] ?? c.continent} · hidden ${countryName(c.hidden_country_id, 'en')} · ${c.id.slice(0, 8)}`;
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Published challenges</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="challenge-stats">
        {tiles.map(([label, n]) => (
          <div key={label} className="rounded-lg border border-fg/15 p-2">
            <div className="text-xs text-[var(--muted)]">{label}</div>
            <div className="text-xl font-bold tabular-nums">{n}</div>
          </div>
        ))}
      </div>
      <h2 className="font-bold">Most played</h2>
      {top.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">No games played yet.</p>
      ) : (
        <ol className="space-y-1 text-sm">
          {top.map((p, i) => (
            <li key={p.challenge_id}>
              <strong>{i + 1}.</strong> {name(byId.get(p.challenge_id)!)} <span className="text-xs text-[var(--muted)]">· {p.plays} games, {p.players} players, {p.finished} finished</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
