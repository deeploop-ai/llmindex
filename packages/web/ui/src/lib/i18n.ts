import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import resourcesToBackend from 'i18next-resources-to-backend';

export const SUPPORTED_LANGUAGES = ['zh', 'en'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

const LANG_KEY = 'mossbase_lang';

export function detectLanguage(): Language {
  const stored = localStorage.getItem(LANG_KEY);
  if (stored === 'zh' || stored === 'en') {
    return stored;
  }
  const browser = navigator.language.toLowerCase();
  return browser.startsWith('zh') ? 'zh' : 'en';
}

i18n
  .use(resourcesToBackend((lng: string, ns: string) =>
    import(`../locales/${lng}/${ns}.json`),
  ))
  .use(initReactI18next)
  .init({
    lng: detectLanguage(),
    fallbackLng: 'zh',
    load: 'languageOnly',
    ns: ['common', 'home', 'chat', 'pages', 'ingest', 'lint', 'settings'],
    defaultNS: 'common',
    supportedLngs: [...SUPPORTED_LANGUAGES],
    interpolation: { escapeValue: false },
  });

export function setUiLanguage(lang: Language) {
  localStorage.setItem(LANG_KEY, lang);
  void i18n.changeLanguage(lang);
}

export default i18n;
