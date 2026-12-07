import { create } from "zustand";
import { getLocale, isLocale, setLocale as setTextLocale, t, type Locale } from "@content/text";

/**
 * 화면 언어. 고른 언어는 localStorage에 남겨 다시 열어도 유지한다.
 * 처음에는 브라우저 언어가 한국어면 한국어, 아니면 영어로 시작한다.
 */

const STORAGE_KEY = "devil-manager.locale";

function storedLocale(): Locale | undefined {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isLocale(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** 브라우저 언어 목록의 첫 항목으로 고른다. */
export function browserLocale(languages: readonly string[]): Locale {
  const first = languages[0]?.toLowerCase() ?? "";
  return first.startsWith("ko") ? "ko" : "en";
}

function applyToDocument(locale: Locale): void {
  document.documentElement.lang = locale;
  document.title = t("app.title");
}

interface LocaleState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

export const useLocale = create<LocaleState>((set) => ({
  locale: getLocale(),
  setLocale(locale) {
    setTextLocale(locale);
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // 저장할 수 없으면(사생활 보호 모드 등) 이번 실행에만 쓴다.
    }
    applyToDocument(locale);
    set({ locale });
  },
}));

/** 첫 렌더 전에 부른다. 저장된 언어, 없으면 브라우저 언어. */
export function initLocale(): Locale {
  const languages = navigator.languages.length > 0 ? navigator.languages : [navigator.language];
  const locale = storedLocale() ?? browserLocale(languages);
  setTextLocale(locale);
  applyToDocument(locale);
  useLocale.setState({ locale });
  return locale;
}
