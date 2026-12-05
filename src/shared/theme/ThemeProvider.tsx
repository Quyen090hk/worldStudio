import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import {
  ThemeContext,
  type ResolvedTheme,
  type Theme,
} from "./ThemeContext";
import { safeGetLocalStorage, safeSetLocalStorage } from "../storage/safeStorage";

const STORAGE_KEY = "world-studio-theme";

/** 查询操作系统当前偏好的浅色/深色主题方案。 */
function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") {
    return "light";
  }

  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

/** 读取并迁移持久化存储的主题偏好，兼容旧版 `"system"` 值，默认返回 `"light"`。 */
function getStoredTheme(): Theme {
  if (typeof window === "undefined") {
    return "light";
  }

  const storedTheme = safeGetLocalStorage(STORAGE_KEY);

  if (storedTheme === "light" || storedTheme === "dark") {
    return storedTheme;
  }

  // Migrate the former system-controlled preference to the current resolved
  // value while keeping the same storage key for existing users.
  return storedTheme === "system" ? getSystemTheme() : "light";
}

/** 主题状态提供者组件：同步 DOM `data-theme` 与 `colorScheme` 属性，并使用 View Transitions 平滑切换明暗主题。 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(getStoredTheme);
  const resolvedTheme = theme;
  const transitionRef = useRef<ViewTransition | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;

    root.dataset.theme = resolvedTheme;
    root.style.colorScheme = resolvedTheme;

    safeSetLocalStorage(STORAGE_KEY, theme);
  }, [theme, resolvedTheme]);

  const setTheme = useCallback((nextTheme: Theme) => {
    transitionRef.current?.skipTransition();
    if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setThemeState(nextTheme);
      return;
    }
    // A short crossfade avoids light and dark surfaces changing at different
    // speeds. Theme snapshots must not reuse the frontispiece's quote motion.
    document.documentElement.dataset.themeTransition = "true";
    const transition = document.startViewTransition(() => flushSync(() => setThemeState(nextTheme)));
    transitionRef.current = transition;
    /** 视图过渡完成或中断后清理根节点过渡标记并释放当前过渡引用。 */
    const finish = () => {
      if (transitionRef.current !== transition) return;
      delete document.documentElement.dataset.themeTransition;
      transitionRef.current = null;
    };
    void transition.finished.then(finish, finish);
  }, []);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
    }),
    [theme, resolvedTheme, setTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
