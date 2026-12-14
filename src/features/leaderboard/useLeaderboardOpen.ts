import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';

/** Which leaderboards have reached 10 players (game_config leaderboard_min_players) today (daily) and this week (weekly). Closed boards are not shown at all. */
export function useLeaderboardOpen() {
  const today = new Intl.DateTimeFormat('en-CA').format(new Date());
  const q = useQuery({ queryKey: ['leaderboard-open', today], queryFn: () => api.leaderboardOpen(today), staleTime: 5 * 60_000 });
  const daily = !!q.data?.daily;
  const weekly = !!q.data?.weekly;
  return { daily, weekly, any: daily || weekly, isLoading: q.isLoading };
}
