import { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES, setUiLanguage, type Language } from './i18n';

const LanguageContext = createContext<Language>('zh');

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { i18n } = useTranslation();
  const lang = (i18n.language as Language) ?? 'zh';
  return (
    <LanguageContext.Provider value={lang}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): Language {
  return useContext(LanguageContext);
}

export function LanguageToggle() {
  const { i18n } = useTranslation();
  const lang = (i18n.language as Language) ?? 'zh';
  const next: Language = lang === 'zh' ? 'en' : 'zh';
  return (
    <button
      onClick={() => setUiLanguage(next)}
      title="Language / 语言"
      className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
    >
      {lang === 'zh' ? 'EN' : '中'}
    </button>
  );
}

export const LANG_OPTIONS = [...SUPPORTED_LANGUAGES] as const;
