import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './locales/en.json';
import de from './locales/de.json';

const LANG_KEY = 'lanhome.lang';
const SUPPORTED = ['de', 'en'];

function detectLng() {
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored && SUPPORTED.includes(stored)) return stored;
  } catch {
    // localStorage unavailable → fall back to navigator
  }
  const nav = (typeof navigator !== 'undefined' && navigator.language) || '';
  const navLc = nav.toLowerCase();
  if (navLc.startsWith('de')) return 'de';
  return 'en';
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    de: { translation: de },
  },
  lng: detectLng(),
  fallbackLng: 'en',
  supportedLngs: SUPPORTED,
  interpolation: {
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
});

i18n.on('languageChanged', (lng) => {
  try {
    localStorage.setItem(LANG_KEY, lng);
  } catch {
    // ignore
  }
});

export default i18n;
