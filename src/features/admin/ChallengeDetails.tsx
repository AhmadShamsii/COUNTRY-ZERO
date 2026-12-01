import { useQuery } from '@tanstack/react-query';
import { countryName } from '@/features/countries/registry';
import { statementForRound } from '@/lib/statementCount';
import { adminApi } from './adminApi';
import { fmtDate } from './common';

/** Summary and every round of one challenge (used by Schedule and Challenges). */
export function ChallengeDetails({ id, uses }: { id: string; uses?: { dates: string[]; published: number } | null }) {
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
    // uses: schedule info from the Schedule page (null = never scheduled); elsewhere show the publish date.
    ['Published', uses ? `${uses.published}× · ${uses.dates.join(', ')}` : uses === null ? 'New, never scheduled' : fmtDate(c.published_at)],
    ...(c.mode === 'continent' ? [['Region', c.continent ?? '—'] as [string, string]] : []),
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
