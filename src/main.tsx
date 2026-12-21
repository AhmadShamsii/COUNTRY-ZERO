import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { i18nReady } from './i18n';
import { App } from './app/App';
import { captureAcquisitionSource, trackReturn, startPagePings } from './lib/analytics';
import { installAudio, setHostMuted } from './lib/audio';
import './lib/theme';
import { followPortalMute, isPortal, PORTAL, portalGameReady, portalSdk } from './lib/portal';

// A portal build tags every visitor with the portal, so the admin stats show what it brings.
captureAcquisitionSource(isPortal ? `?utm_source=${PORTAL}&utm_medium=portal` : window.location.search);
void portalSdk();
trackReturn();
startPagePings();
installAudio();
// On a portal, its mute setting wins over the in-game sound settings (CrazyGames requirement).
if (isPortal) followPortalMute(setHostMuted);

const render = () => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  // After the first painted frame, tell the portal the game is ready (Playgama hides its loader then).
  if (isPortal) requestAnimationFrame(() => requestAnimationFrame(portalGameReady));
};
void i18nReady.then(render, render);
