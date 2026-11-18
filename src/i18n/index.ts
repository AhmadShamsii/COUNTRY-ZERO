import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import de from './locales/de.json';
import pt from './locales/pt.json';
import ar from './locales/ar.json';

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

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en }, es: { translation: es }, fr: { translation: fr }, de: { translation: de }, pt: { translation: pt }, ar: { translation: ar } },
    fallbackLng: 'en',
    supportedLngs: SUPPORTED,
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    interpolation: { escapeValue: false },
    detection: { order: ['localStorage', 'navigator'], lookupLocalStorage: 'cz.lang', caches: ['localStorage'] },
    returnNull: false,
  });

i18n.on('languageChanged', applyDocumentLanguage);
if (typeof document !== 'undefined') applyDocumentLanguage(i18n.resolvedLanguage ?? 'en');

export default i18n;
