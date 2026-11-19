/**
 * Light / dark theme. Light is the default for new players; the choice is saved on this device
 * and applied before first paint by public/theme-init.js. Components (and the map) subscribe here.
 */
import { create } from 'zustand';
import { track } from './analytics';

export type Theme = 'light' | 'dark';
const KEY = 'cz.theme';
const THEME_COLOR: Record<Theme, string> = { light: '#f5ecd9', dark: '#0b1724' };

function read(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function apply(t: Theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', t);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[t]);
}

interface ThemeState {
  theme: Theme;
  setTheme: (t: Theme) => void;
  toggle: () => void;
}

export const useTheme = create<ThemeState>((set, get) => ({
  theme: read(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
    apply(theme);
    track('theme_changed', { theme });
    set({ theme });
  },
  toggle: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
}));

apply(useTheme.getState().theme);
