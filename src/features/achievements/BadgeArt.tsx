import { useId } from 'react';
import type { Rarity } from '@/services/api';
import { glyphOf, RARITY, type Glyph } from './catalog';

/** Medallion outline per rarity: circle, shield, hexagon, eight-point star. Drawn on a 64x64 grid. */
const SHAPES: Record<Rarity, string> = {
  common: 'M32 4a28 28 0 1 1 0 56a28 28 0 1 1 0-56z',
  rare: 'M32 3l24 8v19c0 15-10 26-24 31C18 56 8 45 8 30V11z',
  epic: 'M32 3l25 14.5v29L32 61 7 46.5v-29z',
  legendary: 'M32 2l7.6 11.7 13.6-3-3 13.6L62 32l-11.8 7.7 3 13.6-13.6-3L32 62l-7.6-11.7-13.6 3 3-13.6L2 32l11.8-7.7-3-13.6 13.6 3z',
};

/** Glyphs drawn with strokes on a 24x24 grid, centred inside the medallion. */
const GLYPH_PATHS: Record<Glyph, string> = {
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4',
  flag: 'M6 21V4M6 4h10l-2 4 2 4H6',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  crown: 'M4 18h16M5 15 3.5 7l5 4L12 5l3.5 6 5-4L19 15z',
  stars: 'M6 9l1 2 2 .3-1.5 1.4.4 2.1L6 13.8 4.1 14.8l.4-2.1L3 11.3l2-.3zM18 9l1 2 2 .3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.4 2-.3zM12 3l1.2 2.4 2.6.4-1.9 1.8.5 2.6L12 9l-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z',
  mountain: 'M3 19 9.5 8l4 6.5L16 11l5 8zM8 10.5l1.5 1.5 1.5-1.5',
  castle: 'M5 20V9h2v2h2V9h2v2h2V9h2v2h2V9h2v11zM10 20v-4h4v4M12 4v5M12 4h3l-1 1 1 1h-3',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1',
  wave: 'M3 10c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
  compass: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
  diamond: 'M7 4h10l4 5-9 11L3 9zM3 9h18M9.5 4 8 9l4 11 4-11-1.5-5',
  heart: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10zM12 11v3',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 11a2.5 2.5 0 1 0 0-5M18 14c1.9.6 3 2.4 3 4.5',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM12 9v4M12 15.5v.5',
  bolt: 'M13 2 5 13h6l-1 9 8-11h-6z',
  flame: 'M12 21c-4 0-6-3-6-6 0-4 3-6 4-10 2 2 3 4 3 6 1-1 2-2 2-4 2 2 3 5 3 8 0 3-2 6-6 6z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M12 14h2M8 17h2',
  medal: 'M8 3l4 7 4-7M6 3h4M14 3h4M12 10a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM12 13l1 2 2 .3-1.5 1.4.4 2-1.9-1-1.9 1 .4-2-1.5-1.4 2-.3z',
};

/**
 * One badge. Locked badges are greyed out with a padlock. Pure SVG, so it is crisp at any size and needs no
 * image downloads. Colours stay the same in light and dark themes (they sit on their own medallion).
 */
export function BadgeArt({ id, rarity, locked = false, size = 64, className }: { id: string; rarity: Rarity; locked?: boolean; size?: number; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const c = RARITY[rarity];
  const from = locked ? '#9aa6b2' : c.from;
  const to = locked ? '#5b6672' : c.to;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden data-rarity={rarity} data-locked={locked ? '1' : '0'}>
      <defs>
        <linearGradient id={`g${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
        <linearGradient id={`s${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={SHAPES[rarity]} fill={`url(#g${uid})`} stroke={to} strokeWidth="2" strokeLinejoin="round" />
      <path d={SHAPES[rarity]} fill={`url(#s${uid})`} transform="translate(32 32) scale(0.8) translate(-32 -32)" />
      <g transform="translate(18 18) scale(1.1667)" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" opacity={locked ? 0.55 : 1}>
        <path d={GLYPH_PATHS[glyphOf(id)]} />
      </g>
      {locked && (
        <g transform="translate(40 40)">
          <circle cx="10" cy="10" r="10" fill="#2b3440" stroke="#fff" strokeWidth="1.5" />
          <path d="M6.5 9.5h7v6h-7zM8 9.5V7.5a2 2 0 0 1 4 0v2" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}
