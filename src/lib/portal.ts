/**
 * Portal builds (VITE_PORTAL=crazygames): the same game packaged as a zip for a web-game portal.
 * Portals forbid links that lead to a playable copy elsewhere and external logins, so a portal build
 * hides sharing, challenge links, Discord, install, reminders and sign-in, and opens with a guest session.
 * The normal kliminate.com build is unchanged (PORTAL is '').
 */
export const PORTAL: string = (import.meta.env.VITE_PORTAL as string | undefined) ?? '';
export const isPortal = PORTAL !== '';

/** A file from public/, resolved against the build's base ('/' on kliminate.com, './' inside a portal zip). */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

/** An absolute URL for a public/ file (MapLibre needs one for the tiles). */
export const assetUrl = (path: string) => new URL(asset(path), window.location.href).href;

interface CrazySdk {
  init: () => Promise<void>;
  game: {
    gameplayStart: () => void;
    gameplayStop: () => void;
    settings?: { muteAudio?: boolean };
    addSettingsChangeListener?: (listener: (settings: { muteAudio?: boolean }) => void) => void;
  };
}
declare global {
  interface Window {
    CrazyGames?: { SDK: CrazySdk };
  }
}

let sdk: Promise<CrazySdk | null> | null = null;

/** Loads the CrazyGames SDK v3 once (crazygames build only). Never throws: the game must run without it. */
export function portalSdk(): Promise<CrazySdk | null> {
  if (PORTAL !== 'crazygames') return Promise.resolve(null);
  sdk ??= new Promise<CrazySdk | null>((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
    s.async = true;
    s.onload = () => {
      const api = window.CrazyGames?.SDK;
      if (!api) return resolve(null);
      api.init().then(
        () => resolve(api),
        () => resolve(null),
      );
    };
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  });
  return sdk;
}

let playing = false;
/** Tells the portal when a round is being played (CrazyGames uses it for its playtime stats). */
export function portalGameplay(on: boolean) {
  if (!isPortal || on === playing) return;
  playing = on;
  void portalSdk().then((api) => {
    try {
      if (on) api?.game.gameplayStart();
      else api?.game.gameplayStop();
    } catch {
      /* SDK not ready: ignore */
    }
  });
}

/**
 * Follows the portal's mute setting (CrazyGames: game.settings.muteAudio, plus its settings-change event).
 * `apply` is called with the current value once the SDK is ready, then on every change.
 */
export function followPortalMute(apply: (muted: boolean) => void) {
  void portalSdk().then((api) => {
    if (!api) return;
    try {
      apply(!!api.game.settings?.muteAudio);
      api.game.addSettingsChangeListener?.((next) => apply(!!next?.muteAudio));
    } catch {
      /* older SDK without settings: nothing to follow */
    }
  });
}
