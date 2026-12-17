import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { RequireAdmin, RequirePlayer, RequireSession } from '@/features/auth/guards';
import { PlayGateProvider } from '@/features/challenges/shared';
import { HowToPlayProvider, useHowToPlay } from '@/components/HowToPlay';
import { PageSpinner } from '@/components/ui';
import { Layout } from './Layout';
// The landing page is part of the first download, so the hero and Play button paint without a second round trip.
import HomePage from '@/features/home/HomePage';
import { ErrorBoundary } from './ErrorBoundary';
import { envOk } from '@/lib/env';
import { toAppError } from '@/lib/errors';
import { isPortal } from '@/lib/portal';

const LoginPage = lazy(() => import('@/features/auth/LoginPage'));
const RegisterPage = lazy(() => import('@/features/auth/RegisterPage'));
const PlayPage = lazy(() => import('@/features/game/PlayPage'));
const ResultsPage = lazy(() => import('@/features/game/ResultsPage'));
const ChallengeLinkPage = lazy(() => import('@/features/challenges/ChallengeLinkPage'));
const ArchivePage = lazy(() => import('@/features/calendar/ArchivePage'));
const DayPage = lazy(() => import('@/features/calendar/DayPage'));
const LeaderboardPage = lazy(() => import('@/features/leaderboard/LeaderboardPage'));
const PlayerPage = lazy(() => import('@/features/leaderboard/PlayerPage'));
const ProfilePage = lazy(() => import('@/features/settings/ProfilePage'));
const AdminApp = lazy(() => import('@/features/admin/AdminApp'));
const PrivacyPage = lazy(() => import('@/features/legal/PrivacyPage'));
const SupportPage = lazy(() => import('@/features/support/SupportPage'));
const UnsubscribePage = lazy(() => import('@/features/reminders/UnsubscribePage'));
const AtlasPage = lazy(() => import('@/features/atlas/AtlasPage'));
const NotFound = lazy(() => import('./NotFound'));

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (count, err) => {
          const code = toAppError(err).code;
          return code === 'network' && count < 2;
        },
      },
    },
  });
}

// Portal zips are served from a sub-folder with no server rewrites, so they route with the URL hash.
const Router = isPortal ? HashRouter : BrowserRouter;

export function App() {
  const [client] = useState(makeClient);
  if (!envOk) {
    return (
      <div className="grid min-h-full place-items-center p-6 text-center" role="alert">
        <p className="max-w-md">Configuration missing: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.</p>
      </div>
    );
  }
  return (
    <QueryClientProvider client={client}>
      <Router>
        <AuthProvider>
          <HowToPlayProvider>
            <PlayGateProvider>
            <ErrorBoundary>
              <Suspense fallback={<PageSpinner />}>
                <Routes>
                  <Route element={<Layout />}>
                    <Route index element={<HomePage />} />
                    <Route path="login" element={<LoginPage />} />
                    <Route path="register" element={<RegisterPage />} />
                    <Route path="c/:challengeId" element={<ChallengeLinkPage />} />
                    <Route path="leaderboard" element={<RequireSession><LeaderboardPage /></RequireSession>} />
                    <Route path="tutorial" element={<PlayPage tutorial />} />
                    <Route path="play/:attemptId" element={<RequireSession><PlayPage /></RequireSession>} />
                    <Route path="atlas" element={<AtlasPage />} />
                    <Route path="atlas/:slug" element={<AtlasPage />} />
                    <Route path="practice/:attemptId" element={<RequireSession><PlayPage practice /></RequireSession>} />
                    <Route path="results/:attemptId" element={<RequireSession><ResultsPage /></RequireSession>} />
                    <Route path="archive" element={<RequireSession><ArchivePage /></RequireSession>} />
                    <Route path="archive/:date" element={<RequireSession><DayPage /></RequireSession>} />
                    <Route path="player/:id" element={<RequireSession><PlayerPage /></RequireSession>} />
                    <Route path="profile" element={<RequirePlayer><ProfilePage /></RequirePlayer>} />
                    <Route path="admin/*" element={<RequireAdmin><AdminApp /></RequireAdmin>} />
                    <Route path="privacy" element={<PrivacyPage />} />
                    <Route path="unsubscribe" element={<UnsubscribePage />} />
                    {!isPortal && <Route path="support" element={<SupportPage />} />}
                    <Route path="home" element={<Navigate to="/" replace />} />
                    {/* Crawlable landing pages (rendered by Pages Functions); in the app they lead into the game. */}
                    <Route path="how-to-play" element={<OpenHowToPlay />} />
                    <Route path="daily" element={<Navigate to="/" replace />} />
                    <Route path="continents/:name" element={<Navigate to="/" replace />} />
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Routes>
              </Suspense>
            </ErrorBoundary>
            </PlayGateProvider>
          </HowToPlayProvider>
        </AuthProvider>
      </Router>
    </QueryClientProvider>
  );
}

function OpenHowToPlay() {
  const howto = useHowToPlay();
  useEffect(() => howto.open(), [howto]);
  return <Navigate to="/" replace />;
}
