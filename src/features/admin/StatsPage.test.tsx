import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const live = {
  from: '2026-12-01', to: '2026-12-16', tz: 'UTC', today: '2026-12-16',
  kpis: { visitors: 10, new_visitors: 5, players: 4, registered_players: 1, guest_players: 3, new_players: 2, new_registered: 0, new_guests: 2, signups: 0,
    returning_players: 1, games: 6, finished: 5, won: 2, games_per_player: 1.5, sessions_tracked: 0, avg_session_sec: null, median_session_sec: null,
    avg_game_sec: null, shares: 1, link_opens: 0, tracking_since: null },
  live: { online_players: 0, online_visitors: 0, active_today: 0, active_7d: 1, active_30d: 2 },
  all_time: { registered: 1, players: 4, registered_players: 1, guest_players: 3, excluded: {}, automated_events: 0 },
  daily: [], games_per_player: [], session_lengths: [], campaigns: [], modes: [], countries: [],
  sources: Array.from({ length: 13 }, (_, i) => ({ source: `site${i}.com`, visitors: 20 - i, players: 1, games: 1 })),
};
const players = (offset: number) => ({
  total: 23,
  rows: Array.from({ length: Math.min(10, 23 - offset) }, (_, i) => ({
    user_id: `u${offset + i}`, kind: 'guest', display_name: `Player ${offset + i}`, country: null, avatar: null,
    joined_at: '2026-12-10T00:00:00Z', games: 1, won: 0, source: 'google.com', last_active: '2026-12-16T00:00:00Z', online: false,
  })),
});
const recentPlayers = vi.fn((_f: string, _t: string, _z: string, _k: string, offset: number) => Promise.resolve(players(offset)));

vi.mock('@/features/admin/adminApi', () => ({
  adminApi: {
    liveStats: () => Promise.resolve(live),
    dailyStats: () => Promise.resolve({ modes: [], days: [], reminders: { on: 0, email_only: 0, push_only: 0, both: 0, browsers: 0 }, players: {} }),
    retention: () => Promise.resolve({
      total: { n: 20, won: 2, lost: 10, quit: 8, d1_n: 18, d1: 3, d7_n: 5, d7: 1 },
      registered_return: { registered: 1, registered_d7: 1, guests: 4, guests_d7: 0 },
      by_source: [{ src: 'google.com', n: 12, won: 1, lost: 6, quit: 5, d1_n: 10, d1: 2, d7_n: 3, d7: 1 }],
      shares: [{ method: 'native', shares: 3 }],
    }),
    recentPlayers,
    playerDetail: () => new Promise(() => undefined),
  },
}));

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const { default: StatsPage } = await import('@/features/admin/StatsPage');

describe('UNIT-ADMIN-STATS dashboard', () => {
  it('shows first-game and D1/D7 numbers and pages its tables', async () => {
    render(<QueryClientProvider client={new QueryClient()}><StatsPage /></QueryClientProvider>);
    const kpis = await screen.findByTestId('retention-kpis');
    expect(within(kpis).getByText('10%')).toBeTruthy(); // won first game 2 of 20
    expect(within(kpis).getByText('40%')).toBeTruthy(); // quit 8 of 20
    expect(within(kpis).getByText('17%')).toBeTruthy(); // D1 3 of 18
    expect(within(kpis).getByText('20%')).toBeTruthy(); // D7 1 of 5
    expect(screen.getByTestId('retention-sources').textContent).toContain('google.com');

    // Recent players: the server sends one page of 10; Next asks for the next page.
    await screen.findByText('Player 0');
    expect(recentPlayers).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), expect.any(String), 'all', 0, 10);
    fireEvent.click(within(screen.getByTestId('stats-player-pager')).getByText('Next'));
    await screen.findByText('Player 10');
    expect(recentPlayers).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), expect.any(String), 'all', 10, 10);
    await waitFor(() => expect(screen.getByTestId('stats-player-pager').textContent).toContain('11–20 of 23'));

    // Sources table: 13 rows, 10 per page.
    expect(screen.getByText('site0.com')).toBeTruthy();
    expect(screen.queryByText('site12.com')).toBeNull();
  });
});
