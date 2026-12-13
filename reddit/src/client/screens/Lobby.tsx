import type { InitResponse } from '../../shared/api';
import { Header, placeLabel } from './common';

export function Lobby({ init, onStart }: { init: InitResponse; onStart: () => void }) {
  const p = init.puzzle!;
  const players = init.board?.players ?? 0;
  return (
    <div className="h-full overflow-y-auto bg-[var(--bg)]">
      <div className="mx-auto flex max-w-xl flex-col gap-5 p-5 sm:p-8">
        <Header p={p} />
        <div className="rounded-3xl bg-[var(--panel-solid)] p-5 shadow-sm ring-1 ring-fg/10">
          <h1 className="font-game text-2xl font-extrabold text-[var(--text)]">Find the hidden country</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {placeLabel(p)} · {p.initialCount} countries · {p.roundCount} rounds · {p.startingPoints} points
          </p>
          <ol className="mt-4 space-y-3 text-sm leading-relaxed text-[var(--text)]">
            <li>
              <b>1. Read the clue.</b> Each round says which countries to eliminate, like “countries with a coastline on the Baltic Sea”.
            </li>
            <li>
              <b>2. Tap them on the map</b> (or in the list), then press <b>Eliminate</b>. Every country that matches goes, even ones you missed.
            </li>
            <li>
              <b>3. Every mistake costs a point:</b> a country you missed or one you picked wrongly. Run out of points and you lose.
            </li>
            <li>
              <b>4. In the final round</b> leave exactly one country standing. If it’s the hidden country, you win.
            </li>
          </ol>
          <button
            className="mt-6 w-full rounded-2xl bg-[var(--primary)] px-6 py-4 font-display text-xl tracking-wide text-white shadow-lg transition active:scale-[0.98]"
            onClick={onStart}
            data-testid="start"
          >
            PLAY
          </button>
          <p className="mt-3 text-center text-xs text-[var(--muted)]">
            {players > 0 ? `${players} ${players === 1 ? 'player has' : 'players have'} played this puzzle` : 'Be the first to play this puzzle'}
            {!init.loggedIn && ' · log in to Reddit to keep your streak and join the leaderboard'}
          </p>
        </div>
        {!init.isLatest && <p className="text-center text-xs text-[var(--muted)]">This is an older puzzle. You can still play it, but only the newest puzzle counts for your streak.</p>}
      </div>
    </div>
  );
}
