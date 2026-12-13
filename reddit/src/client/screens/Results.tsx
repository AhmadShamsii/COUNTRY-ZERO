import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { showLoginPrompt, showShareSheet, showToast } from '@devvit/web/client';
import { countryName } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { formatDuration } from '@/utils/format';
import { performanceBand } from '@/lib/engine/scoring';
import { squares } from '@/features/game/shareCard';
import type { InitResponse } from '../../shared/api';
import { call } from '../anon';
import { Header, placeEmoji, placeLabel, untilNextPuzzle } from './common';

export function Results({ init, onRefresh }: { init: InitResponse; onRefresh: () => void }) {
  const { t, i18n } = useTranslation();
  const p = init.puzzle!;
  const a = init.attempt!;
  const won = a.status === 'won';
  const score = a.score ?? 0;
  const band = performanceBand(won, a.mistakes_remaining, a.starting_points);
  const strip = squares(a.history.map((h) => h.points_lost), a.round_count, !won);
  const hidden = a.hidden_country_id;
  const reason = won ? null : a.end_reason === 'wrong_final_country' ? 'Wrong country left in the final round' : `Out of points in round ${Math.max(1, a.history.length)}`;
  const [composing, setComposing] = useState(false);
  const [message, setMessage] = useState('');
  const [posting, setPosting] = useState(false);
  const [commented, setCommented] = useState(init.commented);
  const [showRounds, setShowRounds] = useState(false);

  const comment = async () => {
    setPosting(true);
    try {
      await call('/api/comment', { body: { message } });
      setCommented(true);
      setComposing(false);
      showToast('Your score is in the comments');
    } catch (e) {
      showToast(e instanceof Error && e.message === 'already_commented' ? 'You already commented your score' : 'Could not post the comment');
    } finally {
      setPosting(false);
    }
  };
  const share = () =>
    void showShareSheet({
      title: `Kliminate #${p.no}`,
      text: `Kliminate #${p.no} ${placeEmoji(p)} ${placeLabel(p)}\n${strip}\n${won ? `Found the hidden country · ${score}/${a.starting_points}` : 'The hidden country got away'}`,
    }).catch(() => undefined);

  return (
    <div className="kz-scroll h-full overflow-y-auto bg-[var(--bg)]">
      <div className="mx-auto flex max-w-lg flex-col gap-3 p-3">
        <Header p={p} />

        <section className="rounded-2xl bg-[var(--panel-solid)] p-4 text-center shadow-sm ring-1 ring-fg/10" data-testid="result">
          <div className={`font-display text-2xl tracking-wide ${won ? 'text-[var(--teal)]' : 'text-[var(--danger)]'}`}>{won ? 'YOU WON' : 'YOU LOST'}</div>
          {reason && <p className="mt-1 text-sm text-[var(--muted)]">{reason}</p>}
          {hidden && (
            <div className="mt-3 flex items-center justify-center gap-3">
              <Flag id={hidden} size={40} eager className="rounded shadow" />
              <div className="text-left">
                <div className="text-xs uppercase tracking-wide text-[var(--muted)]">The hidden country</div>
                <div className="font-game text-base font-extrabold">{countryName(hidden, i18n.language)}</div>
              </div>
            </div>
          )}
          <div className="mt-3 text-xl tracking-widest">{strip}</div>
          <div className="mt-2 flex justify-center gap-6 text-sm">
            <div>
              <div className="font-game text-lg font-extrabold">
                {score}
                <span className="text-sm text-[var(--muted)]">/{a.starting_points}</span>
              </div>
              <div className="text-xs text-[var(--muted)]">{t(`results.bands.${band}`)}</div>
            </div>
            {a.completion_ms != null && (
              <div>
                <div className="font-game text-lg font-extrabold">{formatDuration(a.completion_ms, i18n.language)}</div>
                <div className="text-xs text-[var(--muted)]">time</div>
              </div>
            )}
            {init.stats && (
              <div>
                <div className="font-game text-lg font-extrabold">🔥{init.stats.streak}</div>
                <div className="text-xs text-[var(--muted)]">day streak</div>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {init.loggedIn ? (
              !commented && (
                <button className="rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-bold text-white" onClick={() => setComposing((c) => !c)} data-testid="comment-score">
                  💬 Comment my score
                </button>
              )
            ) : (
              <button className="rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-bold text-white" onClick={() => showLoginPrompt()}>
                Log in to save your streak
              </button>
            )}
            <button className="rounded-lg border border-fg/20 px-3 py-1.5 text-xs font-bold" onClick={share}>
              Share
            </button>
            <button className="rounded-lg border border-fg/20 px-3 py-1.5 text-xs font-bold" onClick={() => setShowRounds((s) => !s)}>
              {showRounds ? 'Hide rounds' : 'See the answers'}
            </button>
          </div>
          {composing && (
            <div className="mt-4 text-left">
              <label className="text-xs text-[var(--muted)]" htmlFor="note">
                Add a comment (optional). Please don’t name the hidden country.
              </label>
              <textarea
                id="note"
                className="mt-1 w-full rounded-xl border border-fg/20 bg-[var(--bg)] p-2 text-sm"
                rows={2}
                maxLength={500}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <div className="mt-2 flex justify-end gap-2">
                <button className="rounded-xl px-3 py-1.5 text-sm" onClick={() => setComposing(false)}>
                  Cancel
                </button>
                <button className="rounded-xl bg-[var(--primary)] px-4 py-1.5 text-sm font-bold text-white disabled:opacity-50" disabled={posting} onClick={() => void comment()}>
                  {posting ? 'Posting…' : 'Post comment'}
                </button>
              </div>
            </div>
          )}
          {commented && <p className="mt-3 text-xs text-[var(--muted)]">Your score is in the comments.</p>}
        </section>

        {showRounds && (
          <section className="rounded-2xl bg-[var(--panel-solid)] p-3 shadow-sm ring-1 ring-fg/10">
            <h2 className="mb-2 font-bold">Rounds</h2>
            <ol className="space-y-3 text-sm">
              {a.history.map((h) => (
                <li key={h.round_no} className="border-t border-fg/10 pt-2 first:border-0 first:pt-0">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold">
                      {h.round_no}. {h.statement}
                    </span>
                    <span className={h.points_lost ? 'text-[var(--danger)]' : 'text-[var(--teal)]'}>{h.points_lost ? `−${h.points_lost}` : '✓'}</span>
                  </div>
                  <div className="mt-1 text-xs text-[var(--muted)]">{(h.eliminated ?? []).map((id) => countryName(id, i18n.language)).join(', ')}</div>
                  {h.missed.length > 0 && <div className="text-xs text-[var(--gold)]">Missed: {h.missed.map((id) => countryName(id, i18n.language)).join(', ')}</div>}
                  {h.incorrect.length > 0 && <div className="text-xs text-[var(--danger)]">Wrong picks: {h.incorrect.map((id) => countryName(id, i18n.language)).join(', ')}</div>}
                  {h.source_name && <div className="text-[11px] text-[var(--muted)]">Source: {h.source_name}</div>}
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="rounded-2xl bg-[var(--panel-solid)] p-3 shadow-sm ring-1 ring-fg/10" data-testid="board">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="font-bold">Today’s leaderboard</h2>
            <button className="text-xs text-[var(--muted)] underline" onClick={onRefresh}>
              refresh
            </button>
          </div>
          {init.board && init.board.rows.length > 0 ? (
            <ol className="space-y-1 text-sm">
              {init.board.rows.map((r) => (
                <li key={r.rank} className={`flex justify-between rounded-lg px-2 py-1 ${r.me ? 'bg-[var(--primary)]/15 font-bold' : ''}`}>
                  <span>
                    {r.rank}. u/{r.name}
                  </span>
                  <span className="tabular-nums">{r.score}</span>
                </li>
              ))}
              {init.board.me && init.board.me.rank > init.board.rows.length && (
                <li className="flex justify-between rounded-lg bg-[var(--primary)]/15 px-2 py-1 font-bold">
                  <span>
                    {init.board.me.rank}. u/{init.board.me.name}
                  </span>
                  <span className="tabular-nums">{init.board.me.score}</span>
                </li>
              )}
            </ol>
          ) : (
            <p className="text-sm text-[var(--muted)]">No logged-in players yet.</p>
          )}
          {init.board && init.board.players > 0 && (
            <p className="mt-2 text-xs text-[var(--muted)]">
              {init.board.players} played · {Math.round((100 * init.board.won) / init.board.players)}% found the hidden country
            </p>
          )}
        </section>

        {init.stats && (
          <p className="text-center text-xs text-[var(--muted)]">
            You: {init.stats.played} played · {init.stats.won} won · best streak {init.stats.maxStreak}
          </p>
        )}
        <p className="pb-4 text-center text-sm font-semibold text-[var(--muted)]">Next puzzle in {untilNextPuzzle()}</p>
      </div>
    </div>
  );
}
