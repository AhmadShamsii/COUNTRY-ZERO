import { useId } from 'react';
import { avatarOf } from './avatars';

/** A player avatar: a round tile in the game's colours with a faint globe grid and a white travel icon. */
export function Avatar({ id, size = 64, className }: { id: string | null | undefined; size?: number; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const a = avatarOf(id);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden data-avatar={a.id}>
      <defs>
        <linearGradient id={`av-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a.from} />
          <stop offset="1" stopColor={a.to} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill={`url(#av-${uid})`} />
      <g fill="none" stroke="#fff" strokeOpacity="0.13" strokeWidth="1.2">
        <ellipse cx="32" cy="32" rx="14" ry="31" />
        <path d="M1 32h62M5 18h54M5 46h54" />
      </g>
      <g transform="translate(14 14) scale(1.5)">
        {a.fill ? (
          <path d={a.path} fill="#fff" />
        ) : (
          <path d={a.path} fill="none" stroke="#fff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
        )}
      </g>
    </svg>
  );
}
