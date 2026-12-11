import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { MapController, webglSupported } from '@/features/map/MapController';
import { preloadFlagSprite, showMapTip, TIP_CLASS } from '@/features/map/tooltip';
import { useTheme } from '@/lib/theme';
import { assetUrl } from '@/lib/portal';

/**
 * The lobby's explore-only world map: pan, zoom and hover for each country's flag and name.
 * It has its own MapController instance, separate from the one used in games, and nothing on it can be selected.
 */
export function LobbyMap({ background = false }: { background?: boolean }) {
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
    preloadFlagSprite();
    const ctl = new MapController();
    ctlRef.current = ctl;
    let cancelled = false;
    ctl
      .mount(ref.current, assetUrl('map/world.pmtiles'), {
        onCountryClick: () => undefined,
        onDisabledClick: () => undefined,
        onHover: (c, p) => showMapTip(tipRef.current, c, p, lang.current, c && !c.playable ? notPlayable.current : undefined),
      }, useTheme.getState().theme)
      .then(() => {
        if (cancelled) return;
        if (background) frameForLobby(ctl, true);
        setStatus('ready');
      })
      .catch(() => !cancelled && setStatus('error'));
    if (import.meta.env.VITE_E2E_HOOKS === '1') {
      (window as unknown as { __czLobby?: unknown }).__czLobby = { project: (id: string) => ctl.project(id), ready: () => ctl.whenReady() };
    }
    const unsubTheme = useTheme.subscribe((s) => ctl.setTheme(s.theme));
    const ro = new ResizeObserver(() => {
      ctl.resize();
      if (background) frameForLobby(ctl, false);
    });
    ro.observe(ref.current);
    return () => {
      cancelled = true;
      unsubTheme();
      delete (window as unknown as { __czLobby?: unknown }).__czLobby;
      ro.disconnect();
      ctl.destroy();
      ctlRef.current = null;
    };
  }, [attempt, background]);

  return (
    <div className={clsx('relative h-full w-full overflow-hidden bg-[var(--ocean)]', background ? '' : 'min-h-[320px] rounded-3xl ring-1 ring-fg/10')} data-testid="lobby-map-shell">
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
          <div className={clsx('max-w-xs rounded-xl bg-[var(--panel)] p-4 text-sm', background && 'hidden lg:block')}>
            <p>{status === 'error' ? t('lobby.mapError') : t('game.mapUnsupported')}</p>
            {status === 'error' && (
              <button type="button" className="mt-3 rounded-lg bg-[var(--primary)] px-4 py-2 font-bold text-[var(--primary-ink)]" onClick={() => { setStatus('loading'); setAttempt((n) => n + 1); }}>
                {t('common.retry')}
              </button>
            )}
          </div>
        </div>
      )}
      {status === 'ready' && (
        <>
          {!background && <p className="pointer-events-none absolute start-3 top-3 z-10 rounded-full bg-[var(--panel-solid)]/85 px-3 py-1 text-[11px] text-[var(--muted)]">{t('lobby.mapHint')}</p>}
          <div className={clsx('absolute end-3 z-20 flex flex-col gap-1', background ? 'top-20 lg:top-auto lg:bottom-8' : 'bottom-8')}>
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
                className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--panel-solid)] text-lg font-bold text-[var(--text)] shadow ring-1 ring-fg/15 hover:bg-fg/10"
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

/**
 * As a lobby backdrop the map keeps the world clear of the panel: on wide screens the left part is
 * padded out (right in RTL), on phones the bottom. The first framing glides in for a little motion.
 */
function frameForLobby(ctl: MapController, intro: boolean) {
  const map = ctl.map;
  if (!map) return;
  const el = map.getContainer();
  const wide = el.clientWidth >= 1024;
  const rtl = document.documentElement.dir === 'rtl';
  const side = wide ? Math.round(el.clientWidth * 0.42) : 0;
  const padding = { top: 40, bottom: wide ? 20 : Math.round(el.clientHeight * 0.5), left: rtl ? 0 : side, right: rtl ? side : 0 };
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  map.easeTo({ padding, center: [20, 22], zoom: wide ? 1.35 : 0.9, duration: intro && !reduce ? 2200 : 0 });
}
