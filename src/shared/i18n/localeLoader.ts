import { safeGetLocalStorage } from "../storage/safeStorage";
import type { Locale } from "./types";

export const STORAGE_KEY = "world-studio-locale";

const loadedMessages: Partial<Record<Locale, Record<string, string>>> = {};

/** 解析应用初始语言，优先读取本地存储，其次回退至浏览器语言偏好。 */
export function getInitialLocale(): Locale {
  if (typeof window === "undefined") return "en-US";
  const stored = safeGetLocalStorage(STORAGE_KEY);
  if (stored === "en-US" || stored === "zh-CN") return stored;
  return navigator.language.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
}

/** 获取已缓存加载的指定语言文案词典。 */
export function getLoadedMessages(locale: Locale): Record<string, string> | undefined {
  return loadedMessages[locale];
}

/** 获取任意已就绪的兜底文案词典，防止切换语言期间界面闪烁原始键名。 */
export function getFallbackMessages(): Record<string, string> {
  return loadedMessages["en-US"] ?? loadedMessages["zh-CN"] ?? {};
}

/** 异步按需预加载指定语言的翻译资源并写入内存缓存（英文与中文均按需分包加载）。 */
export async function preloadLocale(locale: Locale): Promise<void> {
  if (loadedMessages[locale]) return;
  if (locale === "zh-CN") {
    const module = await import("./zh-CN");
    loadedMessages["zh-CN"] = module.zhCN;
    return;
  }
  const module = await import("./en-US");
  loadedMessages["en-US"] = module.enUS;
}
