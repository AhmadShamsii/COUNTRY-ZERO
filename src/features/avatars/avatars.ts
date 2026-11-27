/**
 * The 20 player avatars. Pure data (no React), so the server list and tests can share it.
 * Keep AVATAR_IDS in sync with the check constraint in migration 20261127000052_avatars_history.sql.
 */
export interface AvatarDef {
  id: string;
  from: string;
  to: string;
  /** Icon on a 24x24 grid, drawn in white. */
  path: string;
  /** Filled shape instead of a stroked line icon. */
  fill?: boolean;
}

/** The default for every new account and guest: a plain head-and-shoulders figure that suits anyone. */
export const DEFAULT_AVATAR = 'explorer';

export const AVATARS: AvatarDef[] = [
  { id: 'explorer', from: '#14b48c', to: '#0b7a60', fill: true, path: 'M12 4a4.2 4.2 0 1 0 0 8.4a4.2 4.2 0 1 0 0-8.4zM3.8 21.5c0-4.6 3.7-7.6 8.2-7.6s8.2 3 8.2 7.6z' },
  { id: 'globe', from: '#2f8fd8', to: '#1f5fae', path: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18' },
  { id: 'compass', from: '#f0b429', to: '#c97d0a', path: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM15.5 8.5l-2 5-5 2 2-5z' },
  { id: 'balloon', from: '#f2657f', to: '#c23a57', path: 'M12 3a6 6 0 0 0-6 6c0 3.5 3.5 6 5 8h2c1.5-2 5-4.5 5-8a6 6 0 0 0-6-6zM12 3c-2 2-2.5 9-1 14M12 3c2 2 2.5 9 1 14M10.5 17.5h3v3h-3z' },
  { id: 'plane', from: '#18a7c9', to: '#0a6f8c', fill: true, path: 'M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z' },
  { id: 'sailboat', from: '#4f7df0', to: '#2b4fbf', path: 'M12 3v13M12 4l7 12h-7M11 6l-6 10h6M3 18h18l-2 3H5z' },
  { id: 'anchor', from: '#3d5a80', to: '#22344f', path: 'M12 3a2 2 0 1 0 0 4a2 2 0 1 0 0-4zM12 7v14M8 10h8M4.5 13.5c0 4 3.5 7.5 7.5 7.5s7.5-3.5 7.5-7.5M3 15l1.5-1.5L6 15M18 15l1.5-1.5L21 15' },
  { id: 'mountain', from: '#2fa36b', to: '#1b6e47', path: 'M3 19 9.5 8l4 6.5L16 11l5 8zM8 10.5l1.5 1.5 1.5-1.5' },
  { id: 'volcano', from: '#ef7a2b', to: '#b8430d', path: 'M3 20l6-9h6l6 9zM9 11l1.5 2 1.5-1.5 1.5 1.5L15 11M10 8c0-2 2-2 2-4M14 8c0-1.5 1.5-1.5 1.5-3' },
  { id: 'palm', from: '#2bb3a3', to: '#137a6f', path: 'M12 21c0-5 .5-9 2-12M14 9c-1-3-4-4-7-3M14 9c2-2 5-2 7 0M14 9c-2 0-4 1-5 4M14 9c2 0 4 1 5 4M6 21h12' },
  { id: 'lighthouse', from: '#e0504f', to: '#a32a33', path: 'M10 8h4l1.5 13h-7zM9 8h6M10 8V6l2-2 2 2v2M9.6 12.5h4.8M9.1 16.5h5.8M4.5 5.5l3 1.5M19.5 5.5l-3 1.5M6 21h12' },
  { id: 'pyramid', from: '#e3b23c', to: '#a87a00', path: 'M12 4 2 20h20zM12 4l2.5 16M7 12h10' },
  { id: 'cactus', from: '#6bab3a', to: '#3f7a1d', path: 'M10 21V5a2 2 0 0 1 4 0v16M10 13H8a2 2 0 0 1-2-2V8M14 11h2a2 2 0 0 0 2-2V6M6 21h12' },
  { id: 'pin', from: '#d6457e', to: '#9c2459', path: 'M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12zM12 6.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z' },
  { id: 'telescope', from: '#6a5be0', to: '#3f33a8', path: 'M4 12l11-5.5 2 4L6 16zM15 6.5l2.5-1.2 2 4-2.5 1.2M10 14.5 7 21M12 13.5l3 7.5' },
  { id: 'tent', from: '#b5763d', to: '#7d4a1f', path: 'M3 20 12 5l9 15zM12 12l-3 8M12 12l3 8M2 20h20' },
  { id: 'snowflake', from: '#5fb8e8', to: '#2b7fb8', path: 'M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5' },
  { id: 'sun', from: '#f7c548', to: '#e08a0b', path: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1' },
  { id: 'rocket', from: '#9a4fd6', to: '#6527a3', path: 'M12 2c3 2 5 6 5 11l-2 3H9l-2-3c0-5 2-9 5-11zM12 7.5a2 2 0 1 0 0 4a2 2 0 1 0 0-4zM9 16l-3 3v-4l1-2M15 16l3 3v-4l-1-2M11 19h2l-1 3z' },
  { id: 'island', from: '#1fb6c9', to: '#0d7d8f', path: 'M3 17c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M5 21c2-1.5 4-1.5 6 0s4 1.5 6 0M12 15V7M12 7c-1-2-4-3-6-2M12 7c1-2 4-3 6-2M12 7c-2 0-4 1.5-4.5 4M12 7c2 0 4 1.5 4.5 4' },
];

export const AVATAR_IDS = AVATARS.map((a) => a.id);

export function avatarOf(id: string | null | undefined): AvatarDef {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0]!;
}
