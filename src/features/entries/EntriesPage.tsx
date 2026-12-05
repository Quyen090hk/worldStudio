import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
  BookOpen,
  CheckSquare,
  Copy,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Square,
  Tag,
  Trash2,
  X,
} from "lucide-react";

import { MotionPage } from "../../shared/components/MotionPage";
import {
  listContainer,
  listItem,
  popoverMotion,
  swissSpring,
} from "../../shared/motion/presets";
import { useEntryStore } from "./stores/useEntryStore";
import { deleteEntriesCascade, deleteEntryCascade } from "./actions/deleteEntryCascade";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { formatEntryDate } from "./utils/formatEntryDate";
import type { Entry, EntryType } from "./types";
import { EntryTypeBadge } from "./components/EntryTypeBadge";
import { EntryCardVisual } from "./components/EntryMediaView";
import { getEntryTypeMeta } from "./utils/entryTypeMeta";
import { useI18n } from "../../shared/i18n";
import { useSoftDialog } from "../../shared/components/softDialogContext";
import { SelectMenu } from "../../shared/components/SelectMenu";
import { ProgressiveWindowFooter } from "../../shared/components/ProgressiveWindowFooter";
import { useProgressiveWindow } from "../../shared/hooks/useProgressiveWindow";
import { getEntrySearchText } from "../../shared/search/searchEntries";

type EntryTypeFilter = EntryType | "All";
type EntrySortKey = "updated" | "title" | "type";
type EntryViewMode = "list" | "grid";

const VIEW_STORAGE_KEY = "world-studio-entries-view";

/** 从 localStorage 读取词条列表页的初始视图模式（列表或网格）。 */
function readInitialViewMode(): EntryViewMode {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

const entryTypes: EntryTypeFilter[] = [
  "All",
  "Character",
  "Location",
  "Organization",
  "Item",
  "Event",
];

/** 去除首尾空白并转为小写，用于关键词检索匹配。 */
function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

/** 词条列表页主组件，提供搜索、类型/标签筛选、排序、视图切换及批量操作。 */
export function EntriesPage() {
  const entries = useEntryStore((state) => state.entries);
  const createEntry = useEntryStore((state) => state.createEntry);
  const updateEntry = useEntryStore((state) => state.updateEntry);
  const openCreateEntry = useEntryStore((state) => state.openCreateEntry);
  const openEditEntry = useEntryStore((state) => state.openEditEntry);
  const relationships = useRelationshipStore((state) => state.relationships);
  const activeWorldId = useWorldRegistryStore((state) => state.activeWorldId);
  const reduceMotion = useReducedMotion();

  const navigate = useNavigate();
  const { locale, t } = useI18n();
  const dialog = useSoftDialog();

  const [query, setQuery] = useState("");
  const [selectedType, setSelectedType] = useState<EntryTypeFilter>("All");
  const [selectedTag, setSelectedTag] = useState("All");
  const [sortBy, setSortBy] = useState<EntrySortKey>("updated");
  const [viewMode, setViewMode] = useState<EntryViewMode>(readInitialViewMode);
  const [batchState, setBatchState] = useState<{ worldId: string; active: boolean; ids: string[] }>({
    worldId: activeWorldId,
    active: false,
    ids: [],
  });
  const entryIdSet = useMemo(() => new Set(entries.map((entry) => entry.id)), [entries]);
  const selectMode = batchState.worldId === activeWorldId && batchState.active;
  const selectedIds = useMemo(
    () => (batchState.worldId === activeWorldId ? batchState.ids.filter((id) => entryIdSet.has(id)) : []),
    [activeWorldId, batchState.ids, batchState.worldId, entryIdSet],
  );

  const linkCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rel of relationships) {
      counts.set(rel.sourceEntryId, (counts.get(rel.sourceEntryId) ?? 0) + 1);
      counts.set(rel.targetEntryId, (counts.get(rel.targetEntryId) ?? 0) + 1);
    }
    return counts;
  }, [relationships]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  /** 切换单个词条在批量操作中的选中状态。 */
  function toggleSelect(id: string) {
    setBatchState((current) => {
      const baseIds = current.worldId === activeWorldId ? current.ids : [];
      const nextIds = baseIds.includes(id)
        ? baseIds.filter((item) => item !== id)
        : [...baseIds, id];
      return { worldId: activeWorldId, active: true, ids: nextIds };
    });
  }

  /** 开启或关闭词条列表的批量选择模式并清空已选集合。 */
  function toggleSelectMode() {
    setBatchState((current) => {
      const currentlyActive = current.worldId === activeWorldId && current.active;
      return { worldId: activeWorldId, active: !currentlyActive, ids: [] };
    });
  }

  /** 弹窗输入标签并批量追加到所有已选词条中。 */
  async function handleBulkAddTag() {
    if (selectedIds.length === 0) return;
    const raw = await dialog.prompt({
      title: t("entries.bulkTag"),
      message: t("entries.bulkTagPrompt", { count: selectedIds.length }),
      placeholder: t("common.tags"),
    });
    const tag = raw?.trim();
    if (!tag) return;
    for (const entry of entries) {
      if (!selectedSet.has(entry.id) || entry.tags.includes(tag)) continue;
      updateEntry(entry.id, {
        title: entry.title,
        type: entry.type,
        summary: entry.summary,
        content: entry.content,
        tags: [...entry.tags, tag],
        ...(entry.properties ? { properties: entry.properties } : {}),
        ...(entry.media ? { media: entry.media } : {}),
      });
    }
  }

  /** 确认后级联批量删除当前选中的词条并退出选择模式。 */
  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    const confirmed = await dialog.confirm({
      message: t("entries.bulkDeleteConfirm", { count: selectedIds.length }),
      danger: true,
      confirmLabel: t("common.delete"),
    });
    if (!confirmed) return;
    deleteEntriesCascade(selectedIds, t("entries.selectedCount", { count: selectedIds.length }));
    setBatchState({ worldId: activeWorldId, active: false, ids: [] });
  }

  /** 切换列表/网格视图模式并持久化保存到 localStorage。 */
  function changeViewMode(next: EntryViewMode) {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  const typeCounts = useMemo(() => {
    const counts: Record<EntryTypeFilter, number> = {
      All: entries.length,
      Character: 0,
      Location: 0,
      Organization: 0,
      Item: 0,
      Event: 0,
    };
    entries.forEach((entry) => {
      counts[entry.type] += 1;
    });
    return counts;
  }, [entries]);

  const allTags = useMemo(() => {
    const tags = entries.flatMap((entry) => entry.tags);
    return Array.from(new Set(tags)).sort((a, b) => a.localeCompare(b));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const keyword = normalizeText(query);

    return [...entries]
      .sort((a, b) => {
        if (sortBy === "title") return a.title.localeCompare(b.title, locale);
        if (sortBy === "type") return a.type.localeCompare(b.type) || a.title.localeCompare(b.title, locale);
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      })
      .filter((entry) => {
        const matchesType =
          selectedType === "All" ? true : entry.type === selectedType;
        const matchesTag =
          selectedTag === "All" ? true : entry.tags.includes(selectedTag);

        const searchableText = normalizeText(
          [
            entry.title,
            entry.summary,
            getEntrySearchText(entry),
            entry.type,
            entry.tags.join(" "),
          ].join(" ")
        );

        const matchesKeyword = keyword
          ? searchableText.includes(keyword)
          : true;

        return matchesType && matchesTag && matchesKeyword;
      });
  }, [entries, locale, query, selectedType, selectedTag, sortBy]);

  const entryWindow = useProgressiveWindow(filteredEntries, {
    initialCount: 60,
    step: 60,
    resetKey: `${activeWorldId}:${viewMode}:${query}:${selectedType}:${selectedTag}:${sortBy}`,
  });

  const hasFilters =
    query.trim() !== "" || selectedType !== "All" || selectedTag !== "All";

  /** 重置搜索关键词、类型和标签筛选条件。 */
  function clearFilters() {
    setQuery("");
    setSelectedType("All");
    setSelectedTag("All");
  }

  /** 确认后级联删除单个词条。 */
  async function handleDelete(entryId: string, entryTitle: string) {
    const confirmed = await dialog.confirm({ message: t("entry.deleteConfirm", { title: entryTitle }), danger: true, confirmLabel: t("common.delete") });

    if (confirmed) {
      deleteEntryCascade(entryId);
    }
  }

  /** 复制指定词条及其属性和媒体配置，生成新词条副本。 */
  function handleDuplicate(entry: Entry) {
    createEntry({
      title: `${entry.title} ${t("entries.copySuffix")}`,
      type: entry.type,
      summary: entry.summary,
      content: entry.content,
      tags: [...entry.tags],
      ...(entry.properties ? { properties: structuredClone(entry.properties) } : {}),
      ...(entry.media ? { media: structuredClone(entry.media) } : {}),
    });
  }

  return (
    <MotionPage className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4 pb-1">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="ws-page-heading">{t("nav.entries")}</h1>
            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-solid)] px-2 py-1 text-xs font-medium tabular-nums text-[var(--text-muted)]">
              {t("entries.headerStatus", { count: entries.length })}
            </span>
          </div>
          <p className="ws-page-description">{t("entries.startWriting")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LayoutGroup id="entries-view-mode">
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] p-1">
              {(["list", "grid"] as const).map((mode) => {
                const active = viewMode === mode;
                const Icon = mode === "list" ? List : LayoutGrid;
                const label = mode === "list" ? t("entries.viewList") : t("entries.viewGrid");
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => changeViewMode(mode)}
                    aria-pressed={active}
                    aria-label={label}
                    title={label}
                    className={`relative flex h-8 w-8 items-center justify-center rounded-md transition-colors ${active ? "text-[var(--accent-strong)]" : "text-[var(--text-faint)] hover:text-[var(--text)]"}`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="entries-view-pill"
                        transition={reduceMotion ? { duration: 0 } : swissSpring}
                        className="ws-pill-glide"
                      />
                    ) : null}
                    <Icon size={15} className="relative z-10" />
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
          {entries.length > 0 ? (
            <>
              <button
                type="button"
                onClick={toggleSelectMode}
                aria-pressed={selectMode}
                className={`ws-button-secondary inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${selectMode ? "ws-chip-active" : ""}`}
              >
                <CheckSquare size={15} aria-hidden="true" />
                {t("entries.selectMode")}
              </button>
              <button type="button" onClick={openCreateEntry} className="ws-button-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold">
                <Plus size={16} aria-hidden="true" />
                {t("common.createEntry")}
              </button>
            </>
          ) : null}
        </div>
      </header>
      <div className="ws-editorial-rule" />

      <section className="ws-compact-surface ws-panel-padding-compact">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(14rem,1fr)_10.5rem_10.5rem_10.5rem]">
          <label className="ws-input ws-field flex min-w-0 items-center gap-3 sm:col-span-2 xl:col-span-1">
            <Search
              size={17}
              strokeWidth={1.7}
              className="text-[var(--text-faint)]"
            />

            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("entries.search")}
              aria-label={t("entries.search")}
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-faint)]"
            />

            {query.trim() !== "" ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-faint)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                aria-label={t("entries.clearSearch")}
              >
                <X size={15} strokeWidth={1.8} />
              </button>
            ) : null}
          </label>

          <div className="flex items-center gap-2">
            <SlidersHorizontal
              size={16}
              strokeWidth={1.7}
              className="text-[var(--text-faint)]"
            />

            <SelectMenu
              value={selectedType}
              onChange={setSelectedType}
              ariaLabel={t("entries.allTypes")}
              options={entryTypes.map((type) => ({ value: type, label: type === "All" ? t("entries.allTypes") : t(`type.${type}`) }))}
              className="min-w-0 flex-1"
            />
          </div>

          <div>
            <SelectMenu
              value={selectedTag}
              onChange={setSelectedTag}
              ariaLabel={t("entries.allTags")}
              options={[{ value: "All", label: t("entries.allTags") }, ...allTags.map((tag) => ({ value: tag, label: `#${tag}` }))]}
            />
          </div>

          <div>
            <SelectMenu
              value={sortBy}
              onChange={(value) => setSortBy(value as EntrySortKey)}
              ariaLabel={t("entries.sortUpdated")}
              options={[
                { value: "updated", label: t("entries.sortUpdated") },
                { value: "title", label: t("entries.sortTitle") },
                { value: "type", label: t("entries.sortType") },
              ]}
            />
          </div>

        </div>

        <LayoutGroup id="entries-type-chips">
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {entryTypes.map((type) => {
              const active = selectedType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setSelectedType(type)}
                  aria-pressed={active}
                  className={`relative inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${active ? "border-transparent text-[var(--accent-strong)]" : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"}`}
                >
                  {active ? (
                    <motion.span
                      layoutId="entries-type-pill"
                      transition={reduceMotion ? { duration: 0 } : swissSpring}
                      className="absolute inset-0 rounded-full border border-[var(--accent)] bg-[var(--accent-soft)]"
                    />
                  ) : null}
                  <span className="relative z-10">{type === "All" ? t("entries.allTypes") : t(`type.${type}`)}</span>
                  <span className="relative z-10 tabular-nums opacity-70">{typeCounts[type]}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        <div className="mt-3 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--border)] pt-3">
          <span role="status" aria-live="polite" className="text-xs tabular-nums text-[var(--text-muted)]">
            {t("entries.showing", {
              shown: filteredEntries.length,
              total: entries.length,
            })}
          </span>

          {selectedTag !== "All" ? (
            <span className="max-w-full truncate rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-1 text-xs font-medium text-[var(--text-muted)]">
              {t("entries.tag", { tag: selectedTag })}
            </span>
          ) : null}
          {hasFilters ? (
            <button type="button" onClick={clearFilters} className="ml-auto inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]">
              <X size={13} aria-hidden="true" />
              {t("common.clearFilters")}
            </button>
          ) : null}
        </div>
      </section>

      <section className="ws-compact-surface overflow-hidden">
        {viewMode === "list" ? (
          <div className="hidden grid-cols-[minmax(0,1.7fr)_7rem_minmax(0,1fr)_6.5rem_7.25rem] gap-4 border-b border-[var(--border)] bg-[var(--surface-muted)] px-5 py-3 text-xs font-medium text-[var(--text-muted)] lg:grid">
            <div>{t("common.title")}</div>
            <div>{t("common.type")}</div>
            <div>{t("common.tags")}</div>
            <div>{t("common.updated")}</div>
            <div className="text-right">{t("common.actions")}</div>
          </div>
        ) : null}

        {entries.length === 0 ? (
          <div className="ws-empty-state">
            <BookOpen size={28} strokeWidth={1.4} className="mx-auto mb-4 text-[var(--accent)]" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[var(--text)]">
              {t("dashboard.noEntries")}
            </h3>
            <p className="mt-2 text-sm leading-6">{t("entries.startWriting")}</p>

            <button
              type="button"
              onClick={openCreateEntry}
              className="ws-button-primary mt-5 rounded-lg px-5 py-2.5 text-sm font-semibold"
            >
              {t("common.createEntry")}
            </button>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="ws-empty-state">
            <Search size={28} strokeWidth={1.4} className="mx-auto mb-4 text-[var(--text-faint)]" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[var(--text)]">
              {t("entries.noMatching")}
            </h3>
            <p className="mt-2 text-sm leading-6">{t("entries.tryAnother")}</p>

            <button
              type="button"
              onClick={clearFilters}
              className="ws-button-secondary mt-5 rounded-lg px-5 py-2.5 text-sm font-semibold"
            >
              {t("common.clearFilters")}
            </button>
          </div>
        ) : viewMode === "grid" ? (
          <>
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:p-5">
            {entryWindow.visibleItems.map((entry) => {
              const typeMeta = getEntryTypeMeta(entry.type);
              const hasVisual = Boolean(entry.media?.bannerAssetId || entry.media?.primaryAssetId || entry.media?.holographicCard?.layers.subject);
              const links = linkCounts.get(entry.id) ?? 0;
              const isSelected = selectedSet.has(entry.id);
              return (
                <article
                  key={entry.id}
                  onClick={() => (selectMode ? toggleSelect(entry.id) : navigate(`/entries/${entry.id}`))}
                  className={`ws-card-interactive group relative flex cursor-pointer flex-col overflow-hidden ${isSelected ? "ws-chip-active ring-2 ring-[var(--accent)]" : ""}`}
                >
                  <div className={`relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border)] bg-[var(--surface-muted)] [&>*]:h-full [&>*]:w-full [&>*]:rounded-none ${hasVisual ? "" : typeMeta.softBgClassName}`}>
                    {hasVisual ? <EntryCardVisual entry={entry} /> : <span aria-hidden="true" className="ws-display flex h-full w-full items-center justify-center text-4xl font-semibold text-[var(--text-faint)]">{entry.title.slice(0, 1)}</span>}
                    {selectMode ? (
                      <span className="absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--accent)] shadow-sm">
                        {isSelected ? <CheckSquare size={15} /> : <Square size={15} />}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-center justify-between gap-2">
                      <EntryTypeBadge type={entry.type} onClick={() => setSelectedType(entry.type)} />
                      <div className="flex items-center gap-2">
                        {links > 0 ? <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-[var(--text-faint)]"><Link2 size={11} />{links}</span> : null}
                        <span className="text-[11px] tabular-nums text-[var(--text-faint)]">{formatEntryDate(entry.updatedAt, locale)}</span>
                      </div>
                    </div>
                    <h3 className="mt-3 line-clamp-1 text-base font-semibold text-[var(--text)]">
                      <Link
                        to={`/entries/${entry.id}`}
                        onClick={(event) => {
                          if (selectMode) event.preventDefault();
                          else event.stopPropagation();
                        }}
                        className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                      >
                        {entry.title}
                      </Link>
                    </h3>
                    <p className="mt-1.5 line-clamp-2 flex-1 text-xs leading-5 text-[var(--text-muted)]">
                      {entry.summary || t("common.noSummary")}
                    </p>
                    {entry.tags.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {entry.tags.slice(0, 3).map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={(event) => { event.stopPropagation(); setSelectedTag(tag); }}
                            className="max-w-full truncate rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className="mt-3 flex items-center justify-end gap-1 border-t border-[var(--border)] pt-2.5">
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); openEditEntry(entry.id); }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                        aria-label={t("entries.editAria", { title: entry.title })}
                        title={t("common.edit")}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); handleDuplicate(entry); }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                        aria-label={`${t("entries.duplicate")} ${entry.title}`}
                        title={t("entries.duplicate")}
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); handleDelete(entry.id, entry.title); }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-faint)] hover:bg-red-500/10 hover:text-red-500"
                        aria-label={t("entries.deleteAria", { title: entry.title })}
                        title={t("common.delete")}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <ProgressiveWindowFooter
            hasMore={entryWindow.hasMore}
            remainingCount={entryWindow.remainingCount}
            onShowMore={entryWindow.showMore}
            onShowAll={entryWindow.showAll}
            sentinelRef={entryWindow.sentinelRef}
          />
          </>
        ) : (
          <>
          <motion.div
            variants={listContainer}
            initial="initial"
            animate="animate"
            className="divide-y divide-[var(--border)]"
          >
            {entryWindow.visibleItems.map((entry) => {
              const typeMeta = getEntryTypeMeta(entry.type);
              const hasVisual = Boolean(entry.media?.primaryAssetId || entry.media?.holographicCard?.layers.subject);
              const links = linkCounts.get(entry.id) ?? 0;
              const isSelected = selectedSet.has(entry.id);

              return (
                <motion.article
                  key={entry.id}
                  variants={reduceMotion ? undefined : listItem}
                  onClick={() => (selectMode ? toggleSelect(entry.id) : navigate(`/entries/${entry.id}`))}
                  className={[
                    "group relative cursor-pointer px-4 py-4 transition-colors sm:px-5",
                    isSelected ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--surface-muted)] focus-within:bg-[var(--surface-muted)]",
                  ].join(" ")}
                >
                  <div
                    className={[
                      "pointer-events-none absolute inset-y-3 left-0 w-1 rounded-r-full opacity-0 transition-opacity group-hover:opacity-100",
                      typeMeta.dotClassName,
                    ].join(" ")}
                  />

                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 lg:grid-cols-[minmax(0,1.7fr)_7rem_minmax(0,1fr)_6.5rem_7.25rem] lg:items-center lg:gap-4">
                    <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
                      {selectMode ? (
                        <button
                          type="button"
                          onClick={(event) => { event.stopPropagation(); toggleSelect(entry.id); }}
                          aria-label={entry.title}
                          aria-pressed={isSelected}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-solid)] text-[var(--accent)]"
                        >
                          {isSelected ? <CheckSquare size={15} /> : <Square size={15} />}
                        </button>
                      ) : null}
                      <div className={`flex h-14 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-faint)] [&>*]:h-full [&>*]:w-full [&>*]:rounded-none ${hasVisual ? "" : typeMeta.softBgClassName}`}>
                        {hasVisual ? <EntryCardVisual entry={entry} /> : <span aria-hidden="true" className="flex items-center justify-center text-lg font-semibold">{entry.title.slice(0, 1)}</span>}
                      </div>
                      <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                          <Link
                            to={`/entries/${entry.id}`}
                            onClick={(event) => {
                              if (selectMode) event.preventDefault();
                              else event.stopPropagation();
                            }}
                            className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                          >
                            {entry.title}
                          </Link>
                        </h3>
                        {links > 0 ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-faint)]"><Link2 size={10} />{links}</span> : null}
                      </div>

                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-[var(--text-muted)]">
                        {entry.summary || t("common.noSummary")}
                      </p>
                      </div>
                    </div>

                    <div>
                      <EntryTypeBadge
                        type={entry.type}
                        onClick={() => setSelectedType(entry.type)}
                      />
                    </div>

                    <div className="col-span-2 flex min-w-0 flex-wrap gap-1.5 lg:col-span-1">
                      {entry.tags.slice(0, 4).map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedTag(tag);
                          }}
                          className="max-w-full truncate rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-1 text-[.6875rem] font-medium text-[var(--text-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                        >
                          #{tag}
                        </button>
                      ))}
                      {entry.tags.length > 4 ? <span className="self-center text-xs tabular-nums text-[var(--text-faint)]">+{entry.tags.length - 4}</span> : null}

                      {entry.tags.length === 0 ? (
                        <span className="text-xs text-[var(--text-faint)]">
                          {t("common.noTags")}
                        </span>
                      ) : null}
                    </div>

                    <div className="text-xs tabular-nums text-[var(--text-faint)] lg:text-[var(--text-muted)]">
                      {formatEntryDate(entry.updatedAt, locale)}
                    </div>

                    <div className="col-start-2 row-start-2 flex items-center justify-end gap-1 lg:col-auto lg:row-auto">
                      <motion.button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openEditEntry(entry.id);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                        aria-label={t("entries.editAria", { title: entry.title })}
                      >
                        <Pencil size={16} strokeWidth={1.75} />
                      </motion.button>

                      <motion.button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleDuplicate(entry);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                        aria-label={`${t("entries.duplicate")} ${entry.title}`}
                        title={t("entries.duplicate")}
                      >
                        <Copy size={15} strokeWidth={1.75} />
                      </motion.button>

                      <motion.button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleDelete(entry.id, entry.title);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-faint)] transition-colors hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-300"
                        aria-label={t("entries.deleteAria", { title: entry.title })}
                      >
                        <Trash2 size={16} strokeWidth={1.75} />
                      </motion.button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </motion.div>
          <ProgressiveWindowFooter
            hasMore={entryWindow.hasMore}
            remainingCount={entryWindow.remainingCount}
            onShowMore={entryWindow.showMore}
            onShowAll={entryWindow.showAll}
            sentinelRef={entryWindow.sentinelRef}
          />
          </>
        )}
      </section>
      <AnimatePresence>
        {selectMode && selectedIds.length > 0 ? (
          <motion.div
            initial={reduceMotion ? false : popoverMotion.initial}
            animate={popoverMotion.animate}
            exit={reduceMotion ? undefined : popoverMotion.exit}
            transition={reduceMotion ? { duration: 0 } : popoverMotion.transition}
            className="ws-floating-dock fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface-solid)] px-4 py-2 shadow-xl"
          >
            <span className="px-2 text-xs font-semibold tabular-nums text-[var(--text)]">
              {t("entries.selectedCount", { count: selectedIds.length })}
            </span>
            <button
              type="button"
              onClick={() => void handleBulkAddTag()}
              className="ws-button-secondary inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
            >
              <Tag size={13} />
              {t("entries.bulkTag")}
            </button>
            <button
              type="button"
              onClick={() => void handleBulkDelete()}
              className="ws-danger-button inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
            >
              <Trash2 size={13} />
              {t("common.delete")}
            </button>
            <button
              type="button"
              onClick={() => setBatchState({ worldId: activeWorldId, active: false, ids: [] })}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              aria-label={t("common.close")}
            >
              <X size={14} />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </MotionPage>
  );
}
