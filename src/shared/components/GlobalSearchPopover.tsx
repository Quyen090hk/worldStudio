import { m, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  CalendarClock,
  CornerDownLeft,
  Feather,
  Flag,
  GitBranch,
  Images,
  Languages,
  LibraryBig,
  Map,
  MapPin,
  Plus,
  Settings,
  SunMoon,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, type MutableRefObject } from "react";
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

export type SearchPopoverKeyboardApi = {
  move: (delta: number) => void;
  selectActive: () => void;
};

type SearchItem = {
  id: string;
  path: string;
  title: string;
  description: string;
  kind: "page" | "entry" | "marker" | "province" | "state" | "snapshot" | "timeline" | "asset" | "manuscript" | "action";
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
  { path: "/manuscript", label: "nav.manuscript", description: "search.pageManuscript", icon: LibraryBig },
  { path: "/entries", label: "nav.entries", description: "search.pageEntries", icon: BookOpen },
  { path: "/map", label: "nav.map", description: "search.pageMap", icon: Map },
  { path: "/graph", label: "nav.graph", description: "search.pageGraph", icon: GitBranch },
  { path: "/timeline", label: "nav.timeline", description: "search.pageTimeline", icon: Timer },
  { path: "/canvas", label: "nav.canvas", description: "search.pageCanvas", icon: Boxes },
  { path: "/assets", label: "nav.assets", description: "search.pageAssets", icon: Images },
  { path: "/inspiration", label: "nav.inspiration", description: "search.pageInspiration", icon: Feather },
  { path: "/settings", label: "nav.settings", description: "search.pageSettings", icon: Settings },
];

type GlobalSearchPopoverProps = {
  listId: string;
  query: string;
  setQuery: (next: string) => void;
  activeIndex: number;
  setActiveIndex: (next: number) => void;
  entryType: EntryType | "all";
  setEntryType: (next: EntryType | "all") => void;
  recentQueries: string[];
  onRecordRecentQuery: (value: string) => void;
  onCloseSearch: (options?: { restoreFocus?: boolean }) => void;
  onActiveOptionChange: (optionId: string | undefined) => void;
  keyboardApiRef: MutableRefObject<SearchPopoverKeyboardApi | null>;
};

/** 懒加载的全局搜索结果面板：仅在搜索打开时订阅各业务 store 并计算跨模块检索结果。 */
export function GlobalSearchPopover({
  listId,
  query,
  setQuery,
  activeIndex,
  setActiveIndex,
  entryType,
  setEntryType,
  recentQueries,
  onRecordRecentQuery,
  onCloseSearch,
  onActiveOptionChange,
  keyboardApiRef,
}: GlobalSearchPopoverProps) {
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const navigate = useNavigate();
  const entries = useEntryStore((state) => state.entries);
  const openCreateEntry = useEntryStore((state) => state.openCreateEntry);
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const manuscriptNodes = useManuscriptStore((state) => state.nodes);
  const markers = useMapStore((state) => state.markers);
  const maps = useMapStore((state) => state.maps);
  const generatedMaps = useMapStore((state) => state.generatedMaps);
  const mapSnapshots = useMapStore((state) => state.snapshots);
  const timelineItems = useTimelineStore((state) => state.items);
  const assets = useAssetStore((state) => state.assets);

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
    const entryItems: SearchItem[] = searchEntries(searchableEntries, query, 7).map((entry) => ({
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
    const mapNames = new globalThis.Map(maps.map((m) => [m.id, m.name]));
    const provinceItems: SearchItem[] = [];
    const stateItems: SearchItem[] = [];
    for (const [mapId, gen] of Object.entries(generatedMaps)) {
      const mName = mapNames.get(mapId) ?? t("nav.map");
      for (const geom of gen.provinces) {
        if (provinceItems.length >= 3) break;
        const st = gen.baseProvinces[geom.id];
        const title = st?.name || geom.name;
        const cap = st?.capitalName || geom.capitalName;
        const desc = st?.description || "";
        if (`${title} ${cap} ${desc}`.toLocaleLowerCase().includes(normalizedQuery)) {
          provinceItems.push({
            id: `province:${mapId}:${geom.id}`,
            path: `/map?map=${encodeURIComponent(mapId)}&province=${encodeURIComponent(geom.id)}`,
            title,
            description: `${mName} · ${cap}${desc ? ` · ${desc}` : ""}`,
            kind: "province",
            group: "content",
            icon: Map,
          });
        }
      }
      for (const s of gen.baseStates) {
        if (stateItems.length >= 3) break;
        if (`${s.name} ${s.description}`.toLocaleLowerCase().includes(normalizedQuery)) {
          stateItems.push({
            id: `state:${mapId}:${s.id}`,
            path: s.capitalProvinceId
              ? `/map?map=${encodeURIComponent(mapId)}&province=${encodeURIComponent(s.capitalProvinceId)}`
              : `/map?map=${encodeURIComponent(mapId)}`,
            title: s.name,
            description: `${mName} · ${t("search.mapRealm")}`,
            kind: "state",
            group: "content",
            icon: Flag,
          });
        }
      }
    }
    const snapshotItems: SearchItem[] = mapSnapshots
      .filter((snap) => `${snap.title} ${snap.summary} ${snap.year}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 3)
      .map((snap) => ({
        id: `snapshot:${snap.id}`,
        path: `/map?map=${encodeURIComponent(snap.mapId)}&snapshot=${encodeURIComponent(snap.id)}`,
        title: snap.title,
        description: `${mapNames.get(snap.mapId) ?? t("nav.map")} · ${snap.year}${snap.summary ? ` · ${snap.summary}` : ""}`,
        kind: "snapshot",
        group: "content",
        icon: CalendarClock,
      }));
    const timelineResults: SearchItem[] = timelineItems
      .filter((item) => `${item.title} ${item.description} ${item.category ?? ""} ${item.startYear}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((item) => ({ id: `timeline:${item.id}`, path: `/timeline?item=${encodeURIComponent(item.id)}`, title: item.title || item.description || t("nav.timeline"), description: `${item.startYear}${item.endYear === null ? "" : `–${item.endYear}`}`, kind: "timeline", group: "content", icon: Timer }));
    const assetItems: SearchItem[] = assets
      .filter((asset) => `${asset.name} ${asset.tags.join(" ")} ${asset.kind}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((asset) => ({ id: `asset:${asset.id}`, path: `/assets?asset=${encodeURIComponent(asset.id)}`, title: asset.name, description: asset.tags.length ? asset.tags.map((tag) => `#${tag}`).join(" ") : t("nav.assets"), kind: "asset", group: "content", icon: Images }));
    const matchingCommands = quickActions.filter((item) => `${item.title} ${item.description}`.toLocaleLowerCase().includes(normalizedQuery));

    return [...entryItems, ...manuscriptItems, ...provinceItems, ...stateItems, ...snapshotItems, ...markerItems, ...timelineResults, ...assetItems, ...pageItems, ...matchingCommands].slice(0, 18);
  }, [assets, entries, entryType, generatedMaps, locale, manuscriptNodes, manuscripts, mapSnapshots, maps, markers, query, t, theme, timelineItems]);

  const selectedIndex = items.length ? Math.min(activeIndex, items.length - 1) : 0;

  /** 执行选中的搜索结果或快捷命令，并通知外壳记录最近搜索词。 */
  function selectItem(item: SearchItem) {
    onRecordRecentQuery(query.trim());
    onCloseSearch({ restoreFocus: false });
    if (item.kind === "action") {
      if (item.id === "action:toggle-theme") setTheme(theme === "dark" ? "light" : "dark");
      else if (item.id === "action:toggle-locale") setLocale(locale === "zh-CN" ? "en-US" : "zh-CN");
      else openCreateEntry();
      return;
    }
    navigate(item.path);
  }

  useEffect(() => {
    keyboardApiRef.current = {
      move: (delta) => {
        if (!items.length) return;
        setActiveIndex((selectedIndex + delta + items.length) % items.length);
      },
      selectActive: () => {
        if (items[selectedIndex]) selectItem(items[selectedIndex]);
      },
    };
    return () => {
      keyboardApiRef.current = null;
    };
  });

  useEffect(() => {
    const optionId = items[selectedIndex] ? `${listId}-option-${selectedIndex}` : undefined;
    onActiveOptionChange(optionId);
    if (!optionId) return;
    document.getElementById(optionId)?.scrollIntoView({ block: "nearest" });
  }, [items, listId, onActiveOptionChange, selectedIndex]);

  return (
    <m.div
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
                    <ArrowRight size={16} className="shrink-0 text-[var(--text-faint)]" />
                  </button>
                </div>
              );
            })
          ) : (
            <div role="status" className="px-5 py-8 text-center text-sm text-[var(--text-muted)]">
              <p className="font-semibold text-[var(--text)]">{t("search.noResults")}</p>
              <p className="mt-2 text-xs text-[var(--text-faint)]">{t("search.tryAnother")}</p>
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
    </m.div>
  );
}
