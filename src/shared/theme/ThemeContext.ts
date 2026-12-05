import { createContext, useContext } from "react";

export type Theme = "light" | "dark";
export type ResolvedTheme = Theme;

export type ThemeContextValue = {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
};

export const ThemeContext = createContext<ThemeContextValue | null>(null);

/** 读取当前主题上下文（包含当前主题、解析后主题及切换函数），必须在 ThemeProvider 内调用。 */
export function useTheme() {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }

  return context;
}
