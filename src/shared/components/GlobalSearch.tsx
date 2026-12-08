import { AnimatePresence } from "motion/react";
import { Search } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import type { EntryType } from "../../features/entries/types";
import { useI18n } from "../i18n";
import { hasOpenModal } from "./modalFocus";
import type { SearchPopoverKeyboardApi } from "./GlobalSearchPopover";

/** 延迟加载全局搜索下拉面板，在用户聚焦、悬停或按下 Cmd/Ctrl+K 时按需拉取。 */
const preloadSearchPopover = () =>
  import("./GlobalSearchPopover").then((module) => ({
    default: module.GlobalSearchPopover,
  }));

const GlobalSearchPopover = lazy(preloadSearchPopover);

/** 全局搜索与快捷命令外壳组件：未展开时不订阅业务 store，减少首屏包体积与无关重渲染。 */
export function GlobalSearch() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [entryType, setEntryType] = useState<EntryType | "all">("all");
  const [activeOptionId, setActiveOptionId] = useState<string | undefined>(undefined);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("world-studio.recent-searches") ?? "[]");
      return Array.isArray(stored) ? stored.filter((value): value is string => typeof value === "string").slice(0, 5) : [];
    }
    catch { return []; }
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const keyboardApiRef = useRef<SearchPopoverKeyboardApi | null>(null);
  const listId = useId();

  useEffect(() => {
    /** 响应全局 Cmd/Ctrl+K 快捷键并重置搜索框状态。 */
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (hasOpenModal()) return;
        void preloadSearchPopover();
        setOpen(true);
        setQuery("");
        setActiveIndex(0);
        setEntryType("all");
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  /** 打开全局搜索下拉面板并初始化高亮索引。 */
  const openSearch = useCallback(() => {
    void preloadSearchPopover();
    setOpen((wasOpen) => {
      if (!wasOpen) setActiveIndex(0);
      return true;
    });
  }, []);

  /** 关闭全局搜索下拉面板，并按需恢复输入框焦点。 */
  const closeSearch = useCallback(({ restoreFocus = true } = {}) => {
    // Focus first: its onFocus opens the menu, so closing must be the last update.
    if (restoreFocus) inputRef.current?.focus();
    setOpen(false);
    setActiveOptionId(undefined);
  }, []);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    /** 在点击搜索组件外部区域时关闭下拉面板。 */
    function handleOutsidePointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node))
        closeSearch({ restoreFocus: false });
    }
    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [closeSearch, open]);

  /** 记录最近搜索关键词到本地偏好。 */
  const recordRecentQuery = useCallback((normalizedQuery: string) => {
    if (!normalizedQuery) return;
    setRecentQueries((previous) => {
      const next = [normalizedQuery, ...previous.filter((value) => value !== normalizedQuery)].slice(0, 5);
      try { localStorage.setItem("world-studio.recent-searches", JSON.stringify(next)); }
      catch { /* Optional search history must not prevent navigation. */ }
      return next;
    });
  }, []);

  /** 处理搜索容器内的上下导航、回车确认与 Escape 关闭按键。 */
  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearch();
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      keyboardApiRef.current?.move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      keyboardApiRef.current?.move(-1);
    } else if (event.key === "Enter" && event.target === inputRef.current) {
      event.preventDefault();
      keyboardApiRef.current?.selectActive();
    }
  }

  return (
    <div
      ref={rootRef}
      onKeyDown={handleDialogKeyDown}
      className="relative w-full max-w-sm"
    >
      <div className="ws-input flex h-10 min-w-0 items-center gap-2 rounded-[var(--radius-control)] border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-[var(--text-muted)] sm:h-11 sm:gap-3 sm:px-4">
        <Search size={17} strokeWidth={1.7} className="shrink-0" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          value={query}
          onPointerEnter={() => { void preloadSearchPopover(); }}
          onFocus={openSearch}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          placeholder={t("topbar.search")}
          aria-label={t("search.placeholder")}
          aria-controls={listId}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-activedescendant={open ? activeOptionId : undefined}
          className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-faint)]"
        />
        <span className="ws-kbd hidden shrink-0 rounded-md px-1.5 py-0.5 lg:inline">{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</span>
      </div>

      <AnimatePresence>
        {open ? (
          <Suspense fallback={null}>
            <GlobalSearchPopover
              listId={listId}
              query={query}
              setQuery={setQuery}
              activeIndex={activeIndex}
              setActiveIndex={setActiveIndex}
              entryType={entryType}
              setEntryType={setEntryType}
              recentQueries={recentQueries}
              onRecordRecentQuery={recordRecentQuery}
              onCloseSearch={closeSearch}
              onActiveOptionChange={setActiveOptionId}
              keyboardApiRef={keyboardApiRef}
            />
          </Suspense>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
