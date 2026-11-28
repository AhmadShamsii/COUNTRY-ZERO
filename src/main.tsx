import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { i18nReady } from './i18n';
import { App } from './app/App';
import { captureAcquisitionSource, trackReturn, startPagePings } from './lib/analytics';
import { installAudio } from './lib/audio';
import './lib/theme';

captureAcquisitionSource(window.location.search);
trackReturn();
startPagePings();
installAudio();

const render = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
void i18nReady.then(render, render);
