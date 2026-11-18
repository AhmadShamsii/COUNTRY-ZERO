import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import { toAppError } from '@/lib/errors';
import { useNow } from '@/hooks/useNow';
import { formatDuration } from '@/utils/format';

/** Starts (or resumes) a challenge on the server and navigates to the game screen. */
export function useStartChallenge() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async (challengeId: string) => {
    setBusy(challengeId);
    setError(null);
    try {
      const a = await api.startAttempt(challengeId);
      qc.setQueryData(['attempt', a.id], a);
      void qc.invalidateQueries({ queryKey: ['home'] });
      nav(`/play/${a.id}`);
    } catch (e) {
      const code = toAppError(e).code;
      setError(t(`errors.${code}`, { defaultValue: t('errors.unknown') }));
    } finally {
      setBusy(null);
    }
  };
  return { start, busy, error };
}

/** Countdown corrected by the server/client clock offset so it can't be gamed by changing the device clock (server still enforces). */
export function Countdown({ until, serverNow, onDone }: { until: string; serverNow: string; onDone?: () => void }) {
  const { i18n } = useTranslation();
  const [offset] = useState(() => new Date(serverNow).getTime() - Date.now());
  const now = useNow(1000) + offset;
  const left = new Date(until).getTime() - now;
  if (left <= 0 && onDone) queueMicrotask(onDone);
  return (
    <span className="tabular-nums" data-testid="countdown">
      {formatDuration(left, i18n.language)}
    </span>
  );
}

export function modeLabel(t: (k: string) => string, mode: string, continent: string | null) {
  return mode === 'continent' && continent ? t(`modes.${continent}`) : t('modes.world');
}
