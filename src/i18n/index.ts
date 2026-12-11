import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import en from './locales/en.json';

// English ships with the app; other languages download only when chosen (or detected).
const LOADERS: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
  es: () => import('./locales/es.json'),
  fr: () => import('./locales/fr.json'),
  de: () => import('./locales/de.json'),
  pt: () => import('./locales/pt.json'),
  ar: () => import('./locales/ar.json'),
};
const lazyLocales = {
  type: 'backend' as const,
  init() {},
  read(lng: string, _ns: string, cb: (err: unknown, data?: Record<string, unknown> | false) => void) {
    const load = LOADERS[lng];
    if (!load) return cb(null, lng === 'en' ? en : {});
    load().then((m) => cb(null, m.default), (e) => cb(e, false));
  },
};

export const LANGUAGES = [
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'es', label: 'Español', dir: 'ltr' },
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'de', label: 'Deutsch', dir: 'ltr' },
  { code: 'pt', label: 'Português', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
] as const;
export type LangCode = (typeof LANGUAGES)[number]['code'];
export const SUPPORTED: LangCode[] = LANGUAGES.map((l) => l.code);

export function directionOf(lang: string): 'ltr' | 'rtl' {
  return LANGUAGES.find((l) => l.code === lang)?.dir ?? 'ltr';
}

export function normalizeLang(lang: string | undefined | null): LangCode {
  const base = (lang ?? 'en').toLowerCase().split('-')[0];
  return (SUPPORTED as string[]).includes(base) ? (base as LangCode) : 'en';
}

export function applyDocumentLanguage(lang: string) {
  const l = normalizeLang(lang);
  document.documentElement.lang = l;
  document.documentElement.dir = directionOf(l);
}

/** Resolves once the starting language is ready, so the first paint is never in the wrong language. */
export const i18nReady = i18n
  .use(lazyLocales)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en } },
    partialBundledLanguages: true,
    fallbackLng: 'en',
    supportedLngs: SUPPORTED,
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    interpolation: { escapeValue: false },
    // ?lng=es from the Spanish landing pages wins once, then is remembered in localStorage like a manual choice.
    detection: { order: ['querystring', 'localStorage', 'navigator'], lookupQuerystring: 'lng', lookupLocalStorage: 'cz.lang', caches: ['localStorage'] },
    returnNull: false,
  });

i18n.on('languageChanged', applyDocumentLanguage);
if (typeof document !== 'undefined') applyDocumentLanguage(i18n.resolvedLanguage ?? 'en');

export default i18n;
