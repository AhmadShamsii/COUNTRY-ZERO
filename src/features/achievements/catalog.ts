/**
 * Client-side presentation of achievements: badge glyphs and rarity colours. Unlock rules and progress live
 * on the server (public.achievements + achievement_metrics); names and descriptions are in i18n under
 * achievements.items.<id>. A badge id unknown to this file still renders with a default glyph.
 */
// Kept free of app imports so node-side tests can load it (same union as Rarity in services/api).
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export type Glyph =
  | 'trophy'
  | 'flag'
  | 'globe'
  | 'crown'
  | 'stars'
  | 'mountain'
  | 'castle'
  | 'sun'
  | 'wave'
  | 'compass'
  | 'diamond'
  | 'heart'
  | 'shield'
  | 'bolt'
  | 'flame'
  | 'calendar'
  | 'medal'
  | 'people'
  | 'map';

export const GLYPHS: Record<string, Glyph> = {
  first_victory: 'trophy',
  wins_10: 'trophy',
  wins_50: 'trophy',
  wins_100: 'crown',
  games_25: 'flag',
  games_100: 'flag',
  world_first: 'globe',
  world_conqueror: 'globe',
  world_veteran: 'globe',
  world_legend: 'crown',
  triple_triumph: 'stars',
  triple_crown: 'crown',
  asia_conqueror: 'mountain',
  europe_conqueror: 'castle',
  africa_conqueror: 'sun',
  americas_oceania_conqueror: 'wave',
  continental_explorer: 'compass',
  asia_master: 'mountain',
  europe_master: 'castle',
  africa_master: 'sun',
  americas_oceania_master: 'wave',
  continental_champion: 'crown',
  perfect_survivor: 'diamond',
  flawless_five: 'diamond',
  perfect_planet: 'diamond',
  narrow_escape: 'heart',
  last_stand: 'shield',
  on_a_roll: 'bolt',
  unstoppable: 'bolt',
  juggernaut: 'bolt',
  invincible: 'bolt',
  daily_visitor: 'calendar',
  regular: 'calendar',
  dedicated_player: 'calendar',
  devoted: 'calendar',
  warming_up: 'flame',
  week_warrior: 'flame',
  month_master: 'flame',
  unbreakable: 'flame',
  weekly_champion: 'medal',
  weekly_runner_up: 'medal',
  weekly_third: 'medal',
  kliminate_supporter: 'heart',
  recruiter: 'people',
  recruiter_10: 'people',
  recruiter_25: 'people',
  cartographer: 'map',
};

export const glyphOf = (id: string): Glyph => GLYPHS[id] ?? 'trophy';

/** Badge colours per rarity: [light, dark] gradient stops and the glow colour. Same in both themes. */
export const RARITY: Record<Rarity, { from: string; to: string; glow: string; particles: number; sfx: 'badgeCommon' | 'badgeRare' | 'badgeEpic' | 'badgeLegendary' }> = {
  common: { from: '#4fc3a1', to: '#167a62', glow: 'rgba(47, 209, 166, 0.55)', particles: 10, sfx: 'badgeCommon' },
  rare: { from: '#6aa8ff', to: '#1f4fb8', glow: 'rgba(80, 150, 255, 0.6)', particles: 16, sfx: 'badgeRare' },
  epic: { from: '#c88bff', to: '#6a27b8', glow: 'rgba(176, 100, 255, 0.65)', particles: 24, sfx: 'badgeEpic' },
  legendary: { from: '#ffe08a', to: '#c47a00', glow: 'rgba(255, 196, 60, 0.75)', particles: 36, sfx: 'badgeLegendary' },
};

export const CATEGORIES = ['milestone', 'world', 'continents', 'skill', 'consistency', 'leaderboard', 'supporter', 'social'] as const;

/** Unlocked badges the player has not been shown yet, oldest first. */
export function unseenUnlocks<T extends { unlocked_at: string | null; seen: boolean }>(items: T[]): T[] {
  return items.filter((i) => i.unlocked_at && !i.seen).sort((a, b) => a.unlocked_at!.localeCompare(b.unlocked_at!));
}
