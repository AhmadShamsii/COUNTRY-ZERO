import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api, type AttemptView } from '@/services/api';
import { Button } from '@/components/ui';
import { track } from '@/lib/analytics';
import { modeLabel } from '@/features/challenges/shared';
import { shareText } from './shareCard';
import { isPortal } from '@/lib/portal';

/** Phones and tablets get the system share sheet; desktops copy to the clipboard. */
function useNativeShare(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/**
 * "Share result": the biggest button on the end-of-game screens. The share id is fetched as soon
 * as the game is over, so the tap itself calls navigator.share synchronously (Safari needs that).
 */
function ShareButtonImpl({ a, className, autoFocus, size = 'xl', label, prefix }: { a: AttemptView; className?: string; autoFocus?: boolean; size?: 'lg' | 'xl'; label?: string; prefix?: string }) {
  const { t } = useTranslation();
  const native = useNativeShare();
  const finished = a.status !== 'in_progress';
  const info = useQuery({ queryKey: ['share', a.id], queryFn: () => api.shareAttempt(a.id), enabled: finished, staleTime: 60_000, retry: 1 });
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const share = async () => {
    // Never share without the link: retry instead of falling back to the bare homepage.
    if (!info.data) {
      void info.refetch();
      return;
    }
    const text = (prefix ? `${prefix}\n` : '') + shareText(a, info.data, modeLabel(t, a.mode, a.continent));
    track('result_shared', { method: native ? 'native' : 'clipboard', status: a.status, kind: a.kind, rematch: !!prefix });
    if (native) {
      try {
        await navigator.share({ text });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setToast(t('results.copied'));
    } catch {
      setToast(t('results.copyFailed'));
    }
  };

  return (
    <>
      <Button
        size={size}
        onClick={() => void share()}
        disabled={!info.data && info.isFetching}
        className={className}
        autoFocus={autoFocus}
        data-testid="share-result"
        data-share-ready={info.data ? 'yes' : 'no'}
      >
        {!info.data && info.isFetching ? <span className="cz-spinner" aria-hidden /> : <span aria-hidden>↗</span>} {info.isError && !info.data ? t('common.retry') : label ?? t('results.share')}
      </Button>
      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-[80] mx-auto w-fit max-w-[90vw] rounded-full bg-[var(--text)] px-5 py-2.5 text-sm font-bold text-[var(--bg)] shadow-lg cz-pop" data-testid="share-toast">
          {toast}
        </div>
      )}
    </>
  );
}

/** Hidden in portal builds: portals forbid links to the game elsewhere. */
export const ShareButton = (isPortal ? () => null : ShareButtonImpl) as typeof ShareButtonImpl;
