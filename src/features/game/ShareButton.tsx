import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useQuery } from '@tanstack/react-query';
import { api, type AttemptView } from '@/services/api';
import { Button } from '@/components/ui';
import { track } from '@/lib/analytics';
import { modeLabel } from '@/features/challenges/shared';
import { renderSharePicture, shareOrigin, shareText } from './shareCard';
import { placeLabel } from '@/features/daily/label';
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

/** Words on the share picture, in the player's language (Ahmad 2026-12-16: brag on a win, worth sharing on a loss). */
export function pictureWords(t: TFunction, a: AttemptView, beat: number | null | undefined, place: string) {
  const won = a.status === 'won';
  const flawless = won && a.history.every((h) => h.points_lost === 0);
  const headline = won
    ? t(flawless ? 'sharePic.flawless' : 'sharePic.won', { rounds: a.round_count })
    : a.history.length >= a.round_count || a.end_reason === 'wrong_final_country'
      ? t('sharePic.close')
      : t('sharePic.out', { round: Math.max(1, a.history.length) });
  const sub = beat != null && beat > 0 ? t(won ? 'sharePic.beat' : 'sharePic.further', { pct: beat }) : won ? null : t('sharePic.beatMe', { place });
  return { headline, sub, dare: t(won ? 'sharePic.dareWin' : 'sharePic.dareLoss') };
}

/**
 * "Share picture": a 4:5 picture of the result for WhatsApp status and Instagram stories. Phones get the share sheet
 * with the picture (and the link as text); desktops download it. The picture is drawn as soon as the share link is
 * known, so the tap itself can open the share sheet (Safari needs that).
 */
function SharePictureImpl({ a, className }: { a: AttemptView; className?: string }) {
  const { t } = useTranslation();
  const finished = a.status !== 'in_progress';
  const info = useQuery({ queryKey: ['share', a.id], queryFn: () => api.shareAttempt(a.id), enabled: finished, staleTime: 60_000, retry: 1 });
  const [blob, setBlob] = useState<Blob | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const d = info.data;
  useEffect(() => {
    if (!d) return;
    let live = true;
    const place = placeLabel(t, { mode: a.mode, continent: a.continent, mystery: false }, true);
    const no = d.puzzle_no ?? a.puzzle_no;
    const w = pictureWords(t, a, a.kind === 'daily' ? d.beat_pct : null, place);
    void renderSharePicture({
      label: a.kind === 'daily' && no ? `${t('sharePic.daily')} #${no} · ${place}` : place,
      headline: w.headline,
      sub: w.sub,
      won: a.status === 'won',
      score: a.score ?? 0,
      max: a.starting_points,
      streak: a.kind === 'daily' ? d.streak : 0,
      pointsLost: a.history.map((h) => h.points_lost),
      roundCount: a.round_count,
      dare: w.dare,
      site: shareOrigin().replace(/^https?:\/\//, ''),
      scoreLabel: t('sharePic.score'),
      streakLabel: t('sharePic.streak'),
      roundsLabel: t('sharePic.rounds'),
    }).then((b) => live && setBlob(b));
    return () => {
      live = false;
    };
  }, [d, a, t]);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const name = `kliminate-${a.puzzle_no ?? a.schedule_date ?? a.continent ?? 'result'}.png`;
  const go = async () => {
    if (!blob || !d) return;
    const file = new File([blob], name, { type: 'image/png' });
    const text = shareText(a, d, modeLabel(t, a.mode, a.continent));
    track('result_shared', { method: 'image', status: a.status, kind: a.kind });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setToast(t('sharePic.saved'));
  };

  return (
    <>
      {/* An icon beside Share, not a full button (Ahmad 2026-12-16). */}
      <Button
        variant="secondary"
        onClick={() => void go()}
        disabled={!blob}
        className={`aspect-square !px-0 ${className ?? ''}`}
        aria-label={t('sharePic.button')}
        title={t('sharePic.button')}
        data-testid="share-picture"
        data-picture-ready={blob ? 'yes' : 'no'}
      >
        {!blob ? (
          <span className="cz-spinner" aria-hidden />
        ) : (
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <circle cx="9" cy="10" r="2" />
            <path d="M21 16l-5-5-9 9" />
          </svg>
        )}
      </Button>
      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-[80] mx-auto w-fit max-w-[90vw] rounded-full bg-[var(--text)] px-5 py-2.5 text-sm font-bold text-[var(--bg)] shadow-lg cz-pop" data-testid="share-picture-toast">
          {toast}
        </div>
      )}
    </>
  );
}
export const SharePicture = (isPortal ? () => null : SharePictureImpl) as typeof SharePictureImpl;
