import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import './i18n';
import { App } from './app/App';
import { captureAcquisitionSource, trackReturn } from './lib/analytics';
import { installAudio } from './lib/audio';
import './lib/theme';

captureAcquisitionSource(window.location.search);
trackReturn();
installAudio();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
