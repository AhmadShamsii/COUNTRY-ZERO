/**
 * Inline view shown in the feed: small and fast (no map, no game code). One tap opens the game in expanded mode.
 */
import './splash.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { requestExpandedMode } from '@devvit/web/client';
import type { InitResponse } from '../shared/api';
import { call } from './anon';
import { Logo, placeEmoji, placeLabel, untilNextPuzzle } from './screens/common';

function Splash() {
  const [init, setInit] = useState<InitResponse | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    call<InitResponse>('/api/init').then(setInit, () => setFailed(true));
  }, []);
  const p = init?.puzzle;
  const a = init?.attempt;
  const done = a && a.status !== 'in_progress';
  const strip = a ? a.history.map((h, i) => (a.status === 'lost' && i === a.history.length - 1 ? '🟥' : h.points_lost === 0 ? '🟩' : h.points_lost <= 3 ? '🟨' : '🟥')).join('') : '';
  const players = init?.board?.players ?? 0;
  const label = !a ? 'PLAY' : done ? 'SEE RESULTS' : 'CONTINUE';
  return (
    <div className="splash">
      <div className="glow" />
      <div className="brand">
        <Logo size={56} />
        <div className="word">KLIMINATE</div>
      </div>
      {p ? (
        <>
          <div className="meta">
            Daily puzzle #{p.no} · {placeEmoji(p)} {placeLabel(p)}
          </div>
          <p className="pitch">{done ? (a.status === 'won' ? `You found the hidden country · ${a.score}/${a.starting_points}` : 'The hidden country got away this time') : 'Eliminate countries round by round. The last one standing is the hidden country.'}</p>
          {done && <div className="strip">{strip}</div>}
          <button className="cta" onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}>
            {label}
          </button>
          <div className="foot">
            {players > 0 ? `${players} played${init?.board?.players ? ` · ${Math.round((100 * (init.board.won ?? 0)) / players)}% won` : ''}` : 'Be the first to play'}
            {done && init?.isLatest ? ` · next puzzle in ${untilNextPuzzle()}` : ''}
            {init?.stats && init.stats.streak > 0 ? ` · 🔥${init.stats.streak}` : ''}
          </div>
        </>
      ) : (
        <div className="meta">{failed ? 'Could not load the puzzle. Pull to refresh.' : init ? 'The first puzzle is on its way.' : 'Loading…'}</div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>,
);
