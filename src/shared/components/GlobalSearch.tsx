import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  CornerDownLeft,
  Feather,
  GitBranch,
  Images,
  Languages,
  LibraryBig,
  Map,
  MapPin,
  Plus,
  Search,
  Settings,
  SunMoon,
  Timer,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useNavigate } from "react-router-dom";

import { useEntryStore } from "../../features/entries/stores/useEntryStore";
import { useManuscriptStore } from "../../features/manuscript/stores/useManuscriptStore";
import { useMapStore } from "../../features/map/stores/useMapStore";
import { useTimelineStore } from "../../features/timeline/stores/useTimelineStore";
import { useAssetStore } from "../../features/assets/stores/useAssetStore";
import type { EntryType } from "../../features/entries/types";
import { useI18n } from "../i18n";
import { popoverMotion } from "../motion/presets";
import { getEntrySearchExcerpt, searchEntries } from "../search/searchEntries";
import { useTheme } from "../theme/ThemeContext";
import { hasOpenModal } from "./modalFocus";

type SearchItem = {
  id: string;
  path: string;
  title: string;
  description: string;
  kind: "page" | "entry" | "marker" | "timeline" | "asset" | "manuscript" | "action";
  group: "quick" | "recent" | "content" | "pages";
  icon?: LucideIcon;
  entryType?: EntryType;
};

/** 高亮文本中与搜索关键词匹配的片段。 */
function HighlightedText({ text, query }: { text: string; query: string }) {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return text;
  const pattern = new RegExp(`(${tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text.split(pattern).map((part, index) =>
    tokens.some((token) => token.toLocaleLowerCase() === part.toLocaleLowerCase())
      ? <mark key={`${part}-${index}`} className="rounded-sm bg-[var(--accent-soft)] text-inherit">{part}</mark>
      : part,
  );
}

const destinations: Array<{
  path: string;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    path: "/manuscript",
    label: "nav.manuscript",
    description: "search.pageManuscript",
    icon: LibraryBig,
  },
  {
    path: "/entries",
    label: "nav.entries",
    description: "search.pageEntries",
    icon: BookOpen,
  },
  {
    path: "/map",
    label: "nav.map",
    description: "search.pageMap",
    icon: Map,
  },
  {
    path: "/graph",
    label: "nav.graph",
    description: "search.pageGraph",
    icon: GitBranch,
  },
  {
    path: "/timeline",
    label: "nav.timeline",
    description: "search.pageTimeline",
    icon: Timer,
  },
  {
    path: "/canvas",
    label: "nav.canvas",
    description: "search.pageCanvas",
    icon: Boxes,
  },
  {
    path: "/assets",
    label: "nav.assets",
    description: "search.pageAssets",
    icon: Images,
  },
  {
    path: "/inspiration",
    label: "nav.inspiration",
    description: "search.pageInspiration",
    icon: Feather,
  },
  {
    path: "/settings",
    label: "nav.settings",
    description: "search.pageSettings",
    icon: Settings,
  },
];

/** 全局搜索与快捷命令面板组件，支持 Cmd/Ctrl+K 呼出及跨模块结果检索。 */
export function GlobalSearch() {
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const navigate = useNavigate();
  const entries = useEntryStore((state) => state.entries);
  const openCreateEntry = useEntryStore((state) => state.openCreateEntry);
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const manuscriptNodes = useManuscriptStore((state) => state.nodes);
  const markers = useMapStore((state) => state.markers);
  const timelineItems = useTimelineStore((state) => state.items);
  const assets = useAssetStore((state) => state.assets);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [entryType, setEntryType] = useState<EntryType | "all">("all");
  const [recentQueries, setRecentQueries] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("world-studio.recent-searches") ?? "[]");
      return Array.isArray(stored) ? stored.filter((value): value is string => typeof value === "string").slice(0, 5) : [];
    }
    catch { return []; }
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const items = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const quickActions: SearchItem[] = [
      { id: "action:new-entry", path: "", title: t("search.createEntry"), description: t("search.createEntryHelp"), kind: "action", group: "quick", icon: Plus },
      { id: "action:toggle-theme", path: "", title: t("search.toggleTheme"), description: theme === "dark" ? t("theme.switchToLight") : t("theme.switchToDark"), kind: "action", group: "quick", icon: SunMoon },
      { id: "action:toggle-locale", path: "", title: t("search.toggleLanguage"), description: locale === "zh-CN" ? "English" : "简体中文", kind: "action", group: "quick", icon: Languages },
    ];
    const pageItems: SearchItem[] = destinations
      .map((destination) => ({
        id: `page:${destination.path}`,
        path: destination.path,
        title: t(destination.label),
        description: t(destination.description),
        kind: "page" as const,
        group: "pages" as const,
        icon: destination.icon,
      }))
      .filter(
        (item) =>
          normalizedQuery &&
          `${item.title} ${item.description}`
            .toLocaleLowerCase()
            .includes(normalizedQuery),
      );
    if (!normalizedQuery) {
      const recentItems: SearchItem[] = [...entries]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 5)
        .map((entry) => ({
          id: `entry:${entry.id}`,
          path: `/entries/${entry.id}`,
          title: entry.title || t("entry.untitled"),
          description: entry.summary || t("common.noSummary"),
          kind: "entry",
          group: "recent",
          entryType: entry.type,
        }));
      return [...quickActions, ...recentItems] satisfies SearchItem[];
    }

    const searchableEntries = entryType === "all" ? entries : entries.filter((entry) => entry.type === entryType);
    const entryItems: SearchItem[] = searchEntries(
      searchableEntries,
      query,
      7,
    ).map((entry) => ({
      id: `entry:${entry.id}`,
      path: `/entries/${entry.id}`,
      title: entry.title || t("entry.untitled"),
      description: getEntrySearchExcerpt(entry, query) || t("common.noSummary"),
      kind: "entry",
      group: "content",
      entryType: entry.type,
    }));

    const manuscriptsById = new globalThis.Map(manuscripts.map((item) => [item.id, item.title]));
    const manuscriptItems: SearchItem[] = manuscriptNodes
      .filter((node) => `${node.title} ${node.synopsis} ${node.content}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((node) => ({
        id: `manuscript:${node.id}`,
        path: `/manuscript?node=${encodeURIComponent(node.id)}`,
        title: node.title,
        description: `${t("search.manuscriptSection")} · ${manuscriptsById.get(node.manuscriptId) ?? ""}`,
        kind: "manuscript",
        group: "content",
        icon: LibraryBig,
      }));
    const markerItems: SearchItem[] = markers
      .filter((marker) => `${marker.title} ${marker.description} ${marker.category}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((marker) => ({ id: `marker:${marker.id}`, path: `/map?map=${encodeURIComponent(marker.mapId)}&marker=${encodeURIComponent(marker.id)}`, title: marker.title, description: marker.description || t("search.mapMarker"), kind: "marker", group: "content", icon: MapPin }));
    const timelineResults: SearchItem[] = timelineItems
      .filter((item) => `${item.title} ${item.description} ${item.category ?? ""} ${item.startYear}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((item) => ({ id: `timeline:${item.id}`, path: `/timeline?item=${encodeURIComponent(item.id)}`, title: item.title || item.description || t("nav.timeline"), description: `${item.startYear}${item.endYear === null ? "" : `–${item.endYear}`}`, kind: "timeline", group: "content", icon: Timer }));
    const assetItems: SearchItem[] = assets
      .filter((asset) => `${asset.name} ${asset.tags.join(" ")} ${asset.kind}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((asset) => ({ id: `asset:${asset.id}`, path: `/assets?asset=${encodeURIComponent(asset.id)}`, title: asset.name, description: asset.tags.length ? asset.tags.map((tag) => `#${tag}`).join(" ") : t("nav.assets"), kind: "asset", group: "content", icon: Images }));
    const matchingCommands = quickActions.filter((item) => `${item.title} ${item.description}`.toLocaleLowerCase().includes(normalizedQuery));

    return [...entryItems, ...manuscriptItems, ...markerItems, ...timelineResults, ...assetItems, ...pageItems, ...matchingCommands].slice(0, 16);
  }, [assets, entries, entryType, locale, manuscriptNodes, manuscripts, markers, query, t, theme, timelineItems]);

  const selectedIndex = items.length
    ? Math.min(activeIndex, items.length - 1)
    : 0;

  useEffect(() => {
    /** 响应全局 Cmd/Ctrl+K 快捷键并重置搜索框状态。 */
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (hasOpenModal()) return;
        setOpen(true);
        setQuery("");
        setActiveIndex(0);
        setEntryType("all");
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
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
  }, [open]);

  useEffect(() => {
    if (!open || !items[selectedIndex]) return;
    document
      .getElementById(`${listId}-option-${selectedIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [items, listId, open, selectedIndex]);

  /** 打开全局搜索下拉面板并初始化高亮索引。 */
  function openSearch() {
    if (!open) setActiveIndex(0);
    setOpen(true);
  }

  /** 关闭全局搜索下拉面板，并按需恢复输入框焦点。 */
  function closeSearch({ restoreFocus = true } = {}) {
    // Focus first: its onFocus opens the menu, so closing must be the last update.
    if (restoreFocus) inputRef.current?.focus();
    setOpen(false);
  }

  /** 执行选中的搜索结果或快捷命令，并记录最近搜索词。 */
  function selectItem(item: SearchItem) {
    const normalizedQuery = query.trim();
    if (normalizedQuery) {
      const next = [normalizedQuery, ...recentQueries.filter((value) => value !== normalizedQuery)].slice(0, 5);
      setRecentQueries(next);
      try { localStorage.setItem("world-studio.recent-searches", JSON.stringify(next)); }
      catch { /* Optional search history must not prevent navigation. */ }
    }
    closeSearch({ restoreFocus: false });
    if (item.kind === "action") {
      if (item.id === "action:toggle-theme") setTheme(theme === "dark" ? "light" : "dark");
      else if (item.id === "action:toggle-locale") setLocale(locale === "zh-CN" ? "en-US" : "zh-CN");
      else openCreateEntry();
      return;
    }
    navigate(item.path);
  }

  /** 处理搜索容器内的上下导航、回车确认与 Escape 关闭按键。 */
  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearch();
      return;
    }

    if (event.key === "ArrowDown" && items.length) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % items.length);
    } else if (event.key === "ArrowUp" && items.length) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + items.length) % items.length);
    } else if (
      event.key === "Enter" &&
      event.target === inputRef.current &&
      items[selectedIndex]
    ) {
      event.preventDefault();
      selectItem(items[selectedIndex]);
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
          aria-activedescendant={
            open && items[selectedIndex]
              ? `${listId}-option-${selectedIndex}`
              : undefined
          }
          className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-faint)]"
        />
        <span className="ws-kbd hidden shrink-0 rounded-md px-1.5 py-0.5 lg:inline">{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</span>
      </div>

      <AnimatePresence>
      {open ? (
        <motion.div
          initial={reduceMotion ? false : popoverMotion.initial}
          animate={popoverMotion.animate}
          exit={reduceMotion ? undefined : popoverMotion.exit}
          transition={reduceMotion ? { duration: 0 } : popoverMotion.transition}
          className="fixed left-4 right-4 top-[4.5rem] z-50 origin-top-right sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+.4rem)] sm:w-[min(34rem,calc(100vw-2rem))]"
        >
          <div
            role="search"
            aria-labelledby={`${listId}-title`}
            className="ws-dropdown-surface w-full overflow-hidden"
          >
            <h2 id={`${listId}-title`} className="sr-only">
              {t("search.title")}
            </h2>
            <div
              id={listId}
              role="listbox"
              aria-label={t("search.results")}
              className="max-h-[min(24rem,60vh)] overflow-y-auto p-2"
            >
              {!query.trim() && recentQueries.length ? (
                <div className="flex gap-2 overflow-x-auto border-b border-[var(--border)] px-3 pb-3 pt-2">
                  {recentQueries.map((value) => <button key={value} type="button" onClick={() => { setQuery(value); setActiveIndex(0); }} className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:bg-[var(--surface-muted)]">{value}</button>)}
                </div>
              ) : null}
              {query.trim() ? (
                <div className="flex gap-1.5 overflow-x-auto border-b border-[var(--border)] px-3 py-2">
                  {(["all", "Character", "Location", "Organization", "Item", "Event"] as const).map((type) => <button key={type} type="button" aria-pressed={entryType === type} onClick={() => { setEntryType(type); setActiveIndex(0); }} className={`shrink-0 rounded-full px-3 py-1.5 text-[0.68rem] font-semibold ${entryType === type ? "bg-[var(--accent-soft)] text-[var(--accent-strong)]" : "text-[var(--text-faint)] hover:bg-[var(--surface-muted)]"}`}>{type === "all" ? t("common.all") : t(`type.${type}`)}</button>)}
                </div>
              ) : null}
              {items.length ? (
                items.map((item, index) => {
                  const Icon = item.icon ?? BookOpen;
                  const startsGroup = item.group !== items[index - 1]?.group;
                  const groupLabel = t(`search.group.${item.group}`);
                  return (
                    <div key={item.id}>
                      {startsGroup ? <p className={`${index ? "mt-2 border-t border-[var(--border)] pt-3" : "pt-1"} px-3 pb-1.5 text-[0.62rem] font-bold uppercase tracking-[.18em] text-[var(--text-faint)]`}>{groupLabel}</p> : null}
                      <button
                        id={`${listId}-option-${index}`}
                        type="button"
                        role="option"
                        aria-selected={index === selectedIndex}
                        onMouseEnter={() => setActiveIndex(index)}
                        onFocus={() => setActiveIndex(index)}
                        onClick={() => selectItem(item)}
                        className={`flex w-full items-center gap-3 rounded-[.9rem] px-3 py-2.5 text-left transition ${
                          index === selectedIndex
                            ? "bg-[var(--accent-soft)] text-[var(--text)]"
                            : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                        }`}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[0.75rem] border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--accent)]">
                          <Icon size={16} strokeWidth={1.7} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold">
                              <HighlightedText text={item.title} query={query} />
                            </span>
                            {item.entryType ? (
                              <span className="shrink-0 text-[0.65rem] uppercase tracking-[.12em] text-[var(--text-faint)]">
                                {t(`type.${item.entryType}`)}
                              </span>
                            ) : null}
                          </span>
                          {item.kind !== "page" ? (
                            <span className="mt-1 block truncate text-xs text-[var(--text-faint)]">
                              <HighlightedText text={item.description} query={query} />
                            </span>
                          ) : null}
                        </span>
                        <ArrowRight
                          size={16}
                          className="shrink-0 text-[var(--text-faint)]"
                        />
                      </button>
                    </div>
                  );
                })
              ) : (
                <div
                  role="status"
                  className="px-5 py-8 text-center text-sm text-[var(--text-muted)]"
                >
                  <p className="font-semibold text-[var(--text)]">
                    {t("search.noResults")}
                  </p>
                  <p className="mt-2 text-xs text-[var(--text-faint)]">
                    {t("search.tryAnother")}
                  </p>
                </div>
              )}
            </div>

            <div className="hidden items-center justify-between border-t border-[var(--border)] px-5 py-3 text-[0.68rem] text-[var(--text-faint)] sm:flex">
              <span>{t("search.keyboardHint")}</span>
              <span className="flex items-center gap-1.5">
                <CornerDownLeft size={13} />
                {t("search.openSelected")}
              </span>
            </div>
          </div>
        </motion.div>
      ) : null}
      </AnimatePresence>
    </div>
  );
}
