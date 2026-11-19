import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapController, webglSupported } from '@/features/map/MapController';
import { showMapTip, TIP_CLASS } from '@/features/map/tooltip';

/**
 * The lobby's explore-only world map: pan, zoom and hover for each country's flag and name.
 * It has its own MapController instance, separate from the one used in games, and nothing on it can be selected.
 */
export function LobbyMap() {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const ctlRef = useRef<MapController | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'unsupported'>(() => (webglSupported() ? 'loading' : 'unsupported'));
  const [attempt, setAttempt] = useState(0);
  const lang = useRef(i18n.language);
  lang.current = i18n.language;
  const notPlayable = useRef('');
  notPlayable.current = t('map.legend.disabled');

  useEffect(() => {
    if (!webglSupported() || !ref.current) return;
    const ctl = new MapController();
    ctlRef.current = ctl;
    let cancelled = false;
    ctl
      .mount(ref.current, `${window.location.origin}/map/world.pmtiles`, {
        onCountryClick: () => undefined,
        onDisabledClick: () => undefined,
        onHover: (c, p) => showMapTip(tipRef.current, c, p, lang.current, c && !c.playable ? notPlayable.current : undefined),
      })
      .then(() => !cancelled && setStatus('ready'))
      .catch(() => !cancelled && setStatus('error'));
    if (import.meta.env.VITE_E2E_HOOKS === '1') {
      (window as unknown as { __czLobby?: unknown }).__czLobby = { project: (id: string) => ctl.project(id), ready: () => ctl.whenReady() };
    }
    const ro = new ResizeObserver(() => ctl.resize());
    ro.observe(ref.current);
    return () => {
      cancelled = true;
      delete (window as unknown as { __czLobby?: unknown }).__czLobby;
      ro.disconnect();
      ctl.destroy();
      ctlRef.current = null;
    };
  }, [attempt]);

  return (
    <div className="relative h-full min-h-[320px] w-full overflow-hidden rounded-3xl border border-white/10 bg-[var(--ocean)]" data-testid="lobby-map-shell">
      {status !== 'unsupported' && (
        <div
          ref={ref}
          style={{ position: 'absolute', inset: 0 }}
          role="application"
          aria-label={t('lobby.mapLabel')}
          data-testid="lobby-map"
          data-map-status={status}
          onMouseLeave={() => showMapTip(tipRef.current, null, undefined, lang.current)}
        />
      )}
      <div ref={tipRef} hidden className={TIP_CLASS} style={{ left: 0, top: 0 }} aria-hidden data-testid="lobby-map-tooltip" />
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center" role="status">
          <span className="flex items-center gap-3 rounded-full bg-[var(--panel)] px-4 py-2 text-sm text-[var(--muted)]">
            <span className="cz-spinner" aria-hidden />
            {t('game.mapLoading')}
          </span>
        </div>
      )}
      {(status === 'error' || status === 'unsupported') && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <div className="max-w-xs rounded-xl bg-[var(--panel)] p-4 text-sm">
            <p>{status === 'error' ? t('lobby.mapError') : t('game.mapUnsupported')}</p>
            {status === 'error' && (
              <button type="button" className="mt-3 rounded-lg bg-[var(--coral)] px-4 py-2 font-bold text-black" onClick={() => { setStatus('loading'); setAttempt((n) => n + 1); }}>
                {t('common.retry')}
              </button>
            )}
          </div>
        </div>
      )}
      {status === 'ready' && (
        <>
          <p className="pointer-events-none absolute start-3 top-3 z-10 rounded-full bg-black/50 px-3 py-1 text-[11px] text-white/80">{t('lobby.mapHint')}</p>
          <div className="absolute bottom-8 end-3 z-10 flex flex-col gap-1">
            {[
              ['+', t('map.zoomIn'), () => ctlRef.current?.zoomBy(1)],
              ['−', t('map.zoomOut'), () => ctlRef.current?.zoomBy(-1)],
              ['⟲', t('map.resetView'), () => ctlRef.current?.resetView()],
            ].map(([sym, label, fn]) => (
              <button
                key={label as string}
                type="button"
                aria-label={label as string}
                title={label as string}
                onClick={fn as () => void}
                className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-[var(--panel)] text-lg font-bold hover:bg-white/10"
              >
                {sym as string}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
