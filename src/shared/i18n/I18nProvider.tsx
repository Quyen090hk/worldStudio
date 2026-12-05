import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { I18nContext, type I18nContextValue } from "./I18nContext";
import {
  getFallbackMessages,
  getInitialLocale,
  getLoadedMessages,
  preloadLocale,
  STORAGE_KEY,
} from "./localeLoader";
import { safeSetLocalStorage } from "../storage/safeStorage";
import type { Locale, TranslationParams, Translator } from "./types";

/** 将文案模板中的 `{key}` 占位符替换为对应参数值。 */
function interpolate(value: string, params?: TranslationParams) {
  if (!params) return value;
  return value.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? `{${key}}`));
}

/** 国际化上下文 Provider，管理当前语言状态、按需加载语言包及本地化数字/日期格式化。 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(getInitialLocale);
  const [, setLoadedRevision] = useState(0);

  useEffect(() => {
    let active = true;
    if (!getLoadedMessages(locale)) {
      void preloadLocale(locale).then(() => {
        if (active) setLoadedRevision((revision) => revision + 1);
      });
    }
    document.documentElement.lang = locale;
    safeSetLocalStorage(STORAGE_KEY, locale);
    return () => {
      active = false;
    };
  }, [locale]);

  const fallbackMessages = getFallbackMessages();
  const activeMessages = getLoadedMessages(locale) ?? fallbackMessages;

  const t = useCallback<Translator>(
    (key, params) => interpolate(activeMessages[key] ?? fallbackMessages[key] ?? key, params),
    [activeMessages, fallbackMessages],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t,
      formatNumber: (number) => new Intl.NumberFormat(locale).format(number),
      formatDate: (value, options) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
          ? t("common.invalidDate")
          : new Intl.DateTimeFormat(locale, options).format(date);
      },
    }),
    [locale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
