/**
 * Expanded view: the full game inside the Reddit post. It reuses kliminate.com's game screen (map, question panel,
 * remaining-countries list, round review) and adds a Reddit lobby and results screen.
 */
import './index.css';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { i18nReady } from '@/i18n';
import { useTheme } from '@/lib/theme';
import { preloadFlags } from './stubs/Flag';
import { installAudio, setScene } from '@/lib/audio';
import { PageSpinner } from '@/components/ui';
import type { AttemptView } from '@/services/api';
import type { InitResponse } from '../shared/api';
import { call } from './anon';
import { Lobby } from './screens/Lobby';
import { Play } from './screens/Play';
import { Results } from './screens/Results';

type Screen = { name: 'loading' } | { name: 'error'; message: string } | { name: 'lobby' } | { name: 'play'; attempt: AttemptView } | { name: 'results' };

function App() {
  const [init, setInit] = useState<InitResponse | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });

  const load = useCallback(async (after?: 'results') => {
    try {
      const r = await call<InitResponse>('/api/init');
      setInit(r);
      if (after) return setScreen({ name: 'results' });
      if (!r.puzzle) return setScreen({ name: 'error', message: 'Today’s puzzle is not out yet. Check back soon!' });
      if (r.attempt?.status === 'in_progress') return setScreen({ name: 'play', attempt: r.attempt });
      setScreen(r.attempt ? { name: 'results' } : { name: 'lobby' });
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof Error ? e.message : 'Something went wrong' });
    }
  }, []);
  useEffect(() => void load(), [load]);
  // Background music: lobby and results have their own scenes; the play screen sets 'game' itself.
  useEffect(() => {
    if (screen.name === 'lobby') setScene('lobby');
    if (screen.name === 'results') setScene('results');
  }, [screen.name]);

  const start = async () => {
    setScreen({ name: 'loading' });
    try {
      const a = await call<AttemptView>('/api/start', { body: {} });
      setScreen(a.status === 'in_progress' ? { name: 'play', attempt: a } : { name: 'results' });
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof Error ? e.message : 'Something went wrong' });
    }
  };

  if (screen.name === 'loading') return <PageSpinner label="Loading Kliminate…" />;
  if (screen.name === 'error')
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div>
          <p className="mb-4 font-semibold">{screen.message}</p>
          <button className="rounded-xl bg-[var(--primary)] px-5 py-2 font-bold text-white" onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  if (screen.name === 'play') return <Play attempt={screen.attempt} onFinished={() => void load('results')} />;
  if (!init?.puzzle) return null;
  if (screen.name === 'results') return <Results init={init} onRefresh={() => void load('results')} />;
  return <Lobby init={init} onStart={() => void start()} />;
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
installAudio();
preloadFlags();
// First visit: follow the device's light/dark setting (a saved choice from the toggle wins).
try {
  if (!localStorage.getItem('cz.theme') && window.matchMedia('(prefers-color-scheme: dark)').matches) useTheme.getState().setTheme('dark');
} catch {
  /* storage unavailable */
}
const render = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <div className="flex h-full min-h-0 flex-col">
            <App />
          </div>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
void i18nReady.then(render, render);
