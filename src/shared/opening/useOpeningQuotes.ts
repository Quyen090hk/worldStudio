import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { safeGetLocalStorage, safeSetLocalStorage } from "../storage/safeStorage";
import {
  addCustomOpeningQuote,
  getOpeningQuotes,
  getSelectedOpeningQuote,
  isCustomOpeningQuote,
  removeCustomOpeningQuote,
  selectOpeningQuote,
  type OpeningQuote,
} from "./openingQuotes";

const favoritesKey = "world-studio-favorite-quotes";

/** 从 localStorage 读取指定语言下已收藏的开屏引语索引列表。 */
function readFavorites(locale: string) {
  try {
    const value = JSON.parse(safeGetLocalStorage(`${favoritesKey}.${locale}`) ?? "[]");
    return Array.isArray(value) ? value.filter(Number.isInteger) as number[] : [];
  } catch {
    return [];
  }
}

/** 管理开屏引语的切换、收藏、自定义增删及跨组件选择同步的 React Hook。 */
export function useOpeningQuotes() {
  const { locale } = useI18n();
  const [collectionsByLocale, setCollectionsByLocale] = useState<Partial<Record<string, OpeningQuote[]>>>({});
  const collection = collectionsByLocale[locale] ?? getOpeningQuotes(locale);
  const initial = useMemo(() => getSelectedOpeningQuote(locale), [locale]);
  const [indices, setIndices] = useState<Record<string, number>>(() => ({ [locale]: initial.index }));
  const [favoritesByLocale, setFavoritesByLocale] = useState<Record<string, number[]>>(() => ({ [locale]: readFavorites(locale) }));
  const index = indices[locale] ?? initial.index;
  const favorites = favoritesByLocale[locale] ?? readFavorites(locale);
  const safeIndex = ((index % collection.length) + collection.length) % collection.length;

  useEffect(() => {
    /** 响应全局自定义事件，同步当前语言下其他实例选中的引语索引。 */
    const syncSelection = (event: Event) => {
      const detail = (event as CustomEvent<{ locale?: string; index?: number }>).detail;
      if (detail?.locale !== locale || !Number.isInteger(detail.index)) return;
      setIndices((current) => ({ ...current, [locale]: detail.index! }));
    };
    window.addEventListener("world-studio-opening-quote-selected", syncSelection);
    return () => window.removeEventListener("world-studio-opening-quote-selected", syncSelection);
  }, [locale]);

  const choose = useCallback((nextIndex: number) => {
    const selected = selectOpeningQuote(locale, nextIndex);
    setIndices((current) => ({ ...current, [locale]: selected.index }));
  }, [locale]);

  const next = useCallback(() => choose(safeIndex + 1), [choose, safeIndex]);
  const previous = useCallback(() => choose(safeIndex - 1), [choose, safeIndex]);
  const toggleFavorite = useCallback(() => {
    setFavoritesByLocale((allFavorites) => {
      const current = allFavorites[locale] ?? readFavorites(locale);
      const nextValue = current.includes(safeIndex)
        ? current.filter((value) => value !== safeIndex)
        : [...current, safeIndex];
      safeSetLocalStorage(`${favoritesKey}.${locale}`, JSON.stringify(nextValue));
      return { ...allFavorites, [locale]: nextValue };
    });
  }, [locale, safeIndex]);

  const addQuote = useCallback((quote: OpeningQuote) => {
    const nextIndex = addCustomOpeningQuote(locale, quote);
    selectOpeningQuote(locale, nextIndex);
    setIndices((current) => ({ ...current, [locale]: nextIndex }));
    setCollectionsByLocale((current) => ({ ...current, [locale]: getOpeningQuotes(locale) }));
  }, [locale]);

  const removeQuote = useCallback((quoteIndex: number) => {
    if (!removeCustomOpeningQuote(locale, quoteIndex)) return;
    const remaining = getOpeningQuotes(locale);
    const nextIndex = safeIndex > quoteIndex
      ? safeIndex - 1
      : Math.min(safeIndex, remaining.length - 1);
    const nextFavorites = favorites
      .filter((index) => index !== quoteIndex)
      .map((index) => index > quoteIndex ? index - 1 : index);
    safeSetLocalStorage(`${favoritesKey}.${locale}`, JSON.stringify(nextFavorites));
    selectOpeningQuote(locale, nextIndex);
    setIndices((current) => ({ ...current, [locale]: nextIndex }));
    setFavoritesByLocale((current) => ({ ...current, [locale]: nextFavorites }));
    setCollectionsByLocale((current) => ({ ...current, [locale]: remaining }));
  }, [favorites, locale, safeIndex]);

  return {
    quote: collection[safeIndex],
    index: safeIndex,
    total: collection.length,
    favorite: favorites.includes(safeIndex),
    favorites,
    collection,
    choose,
    next,
    previous,
    toggleFavorite,
    addQuote,
    removeQuote,
    isCustom: (quoteIndex: number) => isCustomOpeningQuote(locale, quoteIndex),
  };
}
