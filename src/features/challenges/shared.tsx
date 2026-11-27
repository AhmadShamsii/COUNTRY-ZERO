import { sfx } from '@/lib/audio';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { api, type AttemptView, type HomeData } from '@/services/api';
import { toAppError } from '@/lib/errors';
import { useNow } from '@/hooks/useNow';
import { formatDuration } from '@/utils/format';
import { useAuth } from '@/features/auth/AuthProvider';
import { SaveProgressDialog } from '@/features/auth/SaveProgressDialog';
import { track } from '@/lib/analytics';

type Action = { kind: 'daily'; challengeId: string } | { kind: 'continent'; continent: string } | { kind: 'link'; id: string };

interface PlayGate {
  /** Starts (or resumes) an official World challenge. */
  startDaily: (challengeId: string) => Promise<void>;
  /** Starts (or resumes) a Continents game. */
  startContinent: (continent: string) => Promise<void>;
  /** Starts the challenge behind a shared link (share id or old challenge uuid). Never prompts. */
  startLink: (id: string) => Promise<void>;
  busy: string | null;
  error: string | null;
  clearError: () => void;
}
const GateCtx = createContext<PlayGate | null>(null);

/**
 * Every new game goes through here: it creates a guest session when needed, shows the
 * "Save your progress" reminder to guests when the server says it is due (never mid-game,
 * never to signed-in players), and then starts the game on the server.
 */
export function PlayGateProvider({ children }: { children: ReactNode }) {
  const nav = useNavigate();
  const loc = useLocation();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { ensureSession, session, isGuest } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Action | null>(null);
  const running = useRef(false);

  const run = useCallback(
    async (a: Action) => {
      if (running.current) return;
      running.current = true;
      setBusy(a.kind === 'daily' ? a.challengeId : a.kind === 'link' ? a.id : a.continent);
      setError(null);
      try {
        let v: AttemptView;
        if (a.kind === 'daily') v = await api.startAttempt(a.challengeId);
        else if (a.kind === 'link') {
          v = await api.startLink(a.id);
          rememberLinkPlay(v.id, a.id);
        } else v = await api.startContinent(a.continent);
        qc.setQueryData(['attempt', v.id], v);
        void qc.invalidateQueries({ queryKey: ['home'] });
        track('game_started', { kind: v.kind, mode: v.mode, from_link: a.kind === 'link' });
        if (a.kind === 'link' && (!session || isGuest)) track('guest_started_from_link', { share_id: a.id });
        sfx('start');
        nav(`/play/${v.id}`);
      } catch (e) {
        const code = toAppError(e).code;
        setError(t(`errors.${code}`, { defaultValue: t('errors.unknown') }));
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [nav, qc, t, session, isGuest],
  );

  const begin = useCallback(
    async (a: Action) => {
      setError(null);
      try {
        await ensureSession();
      } catch {
        setError(t('guest.unavailable'));
        return;
      }
      // A shared link is one tap to play: no reminder in between.
      if (a.kind === 'link') return run(a);
      let home: HomeData | undefined;
      try {
        home = await qc.fetchQuery({ queryKey: ['home'], queryFn: api.home, staleTime: 5_000 });
      } catch {
        /* the start call reports any real problem */
      }
      // Resuming the same game is not "starting the next challenge", so it never prompts.
      const resuming =
        a.kind === 'continent' ? home?.active_continent_attempt?.continent === a.continent : home?.active_attempt?.challenge_id === a.challengeId;
      const cooling = a.kind === 'daily' && !!home?.cooldown_until;
      if (home?.is_guest && home.signin_prompt_due && !resuming && !cooling) {
        setPrompt(a);
        track('signin_prompt_shown', { kind: a.kind });
        return;
      }
      await run(a);
    },
    [ensureSession, qc, run, t],
  );

  const later = async () => {
    const a = prompt;
    setPrompt(null);
    track('signin_prompt_later');
    try {
      await api.dismissSigninPrompt();
    } catch {
      /* the reminder may show again next time; the game still starts */
    }
    void qc.invalidateQueries({ queryKey: ['home'] });
    if (a) await run(a);
  };

  const value: PlayGate = {
    startDaily: (challengeId) => begin({ kind: 'daily', challengeId }),
    startContinent: (continent) => begin({ kind: 'continent', continent }),
    startLink: (id) => begin({ kind: 'link', id }),
    busy,
    error,
    clearError: () => setError(null),
  };
  return (
    <GateCtx.Provider value={value}>
      {children}
      <SaveProgressDialog open={!!prompt} next={loc.pathname} onLater={() => void later()} onClose={() => setPrompt(null)} />
    </GateCtx.Provider>
  );
}

/** Remembers which shared link a game was started from (for the side-by-side comparison). */
export function rememberLinkPlay(attemptId: string, shareId: string) {
  try {
    const m = JSON.parse(localStorage.getItem('cz.linkPlays') ?? '{}') as Record<string, string>;
    m[attemptId] = shareId;
    localStorage.setItem('cz.linkPlays', JSON.stringify(m));
  } catch {
    /* storage unavailable */
  }
}
export function linkPlayOf(attemptId: string): string | null {
  try {
    return (JSON.parse(localStorage.getItem('cz.linkPlays') ?? '{}') as Record<string, string>)[attemptId] ?? null;
  } catch {
    return null;
  }
}

export function usePlayGate(): PlayGate {
  const g = useContext(GateCtx);
  if (!g) throw new Error('PlayGateProvider missing');
  return g;
}

/** Backwards-compatible wrapper used by pages that start official challenges. */
export function useStartChallenge() {
  const g = usePlayGate();
  return { start: g.startDaily, busy: g.busy, error: g.error };
}

/** Countdown corrected by the server/client clock offset so it can't be gamed by changing the device clock (server still enforces). */
export function Countdown({ until, serverNow, onDone }: { until: string; serverNow: string; onDone?: () => void }) {
  const { i18n } = useTranslation();
  const [offset] = useState(() => new Date(serverNow).getTime() - Date.now());
  const now = useNow(1000) + offset;
  const left = new Date(until).getTime() - now;
  const fired = useRef(false);
  useEffect(() => {
    if (left <= 0 && onDone && !fired.current) {
      fired.current = true;
      onDone();
    }
  }, [left, onDone]);
  return (
    <span className="tabular-nums" data-testid="countdown">
      {formatDuration(left, i18n.language)}
    </span>
  );
}

export function modeLabel(t: (k: string) => string, mode: string, continent: string | null) {
  return mode === 'continent' && continent ? t(`modes.${continent}`) : t('modes.world');
}
