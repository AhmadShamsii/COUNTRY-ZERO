import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import { GLYPHS, unseenUnlocks } from '@/features/achievements/catalog';

/** Badge ids defined by the database migration. */
const sql = ['20261127000050_achievements.sql', '20261214000088_leaderboard_10_weekly_podium.sql', '20261215000090_supporter_badge.sql', '20261216000093_notifications_recruiter.sql', '20261216000094_atlas_cartographer.sql']
  .map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8'))
  .join('\n');
const dbIds = [...sql.matchAll(/^(?:\s+\(|select\s+)'([a-z0-9_]+)',\s+'(milestone|world|continents|skill|consistency|leaderboard|supporter|social)'/gm)].map((m) => m[1]);

describe('UNIT-ACH achievements catalog', () => {
  it('UNIT-ACH-01 the migration defines 30 to 50 unique badges', () => {
    expect(dbIds.length).toBeGreaterThanOrEqual(30);
    expect(dbIds.length).toBeLessThanOrEqual(50);
    expect(new Set(dbIds).size).toBe(dbIds.length);
  });
  it('UNIT-ACH-02 every badge has art, a name and a description', () => {
    const items = (en as unknown as { achievements: { items: Record<string, { name: string; desc: string }> } }).achievements.items;
    for (const id of dbIds) {
      expect(GLYPHS[id], id).toBeTruthy();
      expect(items[id]?.name, id).toBeTruthy();
      expect(items[id]?.desc, id).toBeTruthy();
    }
    expect(Object.keys(items).sort()).toEqual([...dbIds].sort());
  });
  it('UNIT-ACH-03 the popup queue holds only unseen unlocks, oldest first', () => {
    const q = unseenUnlocks([
      { id: 'b', unlocked_at: '2026-11-27T10:00:01Z', seen: false },
      { id: 'a', unlocked_at: '2026-11-27T10:00:00Z', seen: false },
      { id: 'c', unlocked_at: '2026-11-27T09:00:00Z', seen: true },
      { id: 'd', unlocked_at: null, seen: false },
    ]);
    expect(q.map((x) => x.id)).toEqual(['a', 'b']);
  });
});
