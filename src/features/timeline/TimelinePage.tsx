import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type WheelEvent,
} from "react";
import {
  CalendarRange,
  ExternalLink,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Map as MapIcon,
  Maximize2,
  Plus,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { MotionPage } from "../../shared/components/MotionPage";
import { ProgressiveWindowFooter } from "../../shared/components/ProgressiveWindowFooter";
import { useProgressiveWindow } from "../../shared/hooks/useProgressiveWindow";
import { useI18n } from "../../shared/i18n";
import { sheetPanel, swissSpring } from "../../shared/motion/presets";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import {
  formatWorldYear,
  isDefaultTimelineLane,
  niceYearStep,
  resolveTimelineItems,
  type ResolvedTimelineItem,
} from "./timelineModel";
import { useTimelineStore } from "./stores/useTimelineStore";
import type {
  TimelineCategory,
  TimelineViewport,
} from "./types";
import { TimelineControls } from "./components/TimelineControls";
import { TimelineComposer } from "./components/TimelineComposer";
import { EraComposer } from "./components/EraComposer";
import { TimelineDetails } from "./components/TimelineDetails";
import { TimelineGalleryView } from "./components/TimelineGalleryView";
import { TimelineStagePreview } from "./components/TimelineStagePreview";
import { compressImageFileToDataUrl } from "./utils/previewImage";
import { useMapStore } from "../map/stores/useMapStore";
import {
  removeTimelineEraWithUndo,
  removeTimelineItemWithUndo,
} from "../../shared/undo/workspaceUndoActions";
import { useUndoStore } from "../../shared/undo/useUndoStore";

const LANE_LABEL_WIDTH = 118;

type PositionedItem = ResolvedTimelineItem & { track: number };

/** 为同一泳道内的时间线事件分配不重叠的轨道行号。 */
function assignTracks(items: ResolvedTimelineItem[], minimumSpan: number) {
  const ends: number[] = [];
  return [...items]
    .sort((left, right) => left.startYear - right.startYear)
    .map<PositionedItem>((item) => {
      const visualEnd = Math.max(
        item.endYear ?? item.startYear,
        item.startYear + minimumSpan,
      );
      let track = ends.findIndex((end) => item.startYear > end);
      if (track === -1) track = ends.length;
      ends[track] = visualEnd;
      return { ...item, track };
    });
}

/** 时间线主页面组件，提供时间轴画布、列表视图、筛选控制、时代与事件编排功能。 */
export function TimelinePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const reduceMotion = useReducedMotion();
  const { locale, t } = useI18n();
  const entries = useEntryStore((state) => state.entries);
  const relationships = useRelationshipStore((state) => state.relationships);
  const storedItems = useTimelineStore((state) => state.items);
  const eras = useTimelineStore((state) => state.eras);
  const lanes = useTimelineStore((state) => state.lanes);
  const yearFormat = useTimelineStore((state) => state.yearFormat);
  const savedViewport = useTimelineStore((state) => state.viewport);
  const createItem = useTimelineStore((state) => state.createItem);
  const updateItem = useTimelineStore((state) => state.updateItem);
  const createEra = useTimelineStore((state) => state.createEra);
  const updateEra = useTimelineStore((state) => state.updateEra);
  const createLane = useTimelineStore((state) => state.createLane);
  const updateLane = useTimelineStore((state) => state.updateLane);
  const deleteLane = useTimelineStore((state) => state.deleteLane);
  const moveLane = useTimelineStore((state) => state.moveLane);
  const setYearFormat = useTimelineStore((state) => state.setYearFormat);
  const persistViewport = useTimelineStore((state) => state.setViewport);
  const requestedItemId = searchParams.get("item");
  const requestedEntryId = searchParams.get("entry");
  const requestedItem = storedItems.find((item) => item.id === requestedItemId)
    ?? storedItems.find((item) => requestedEntryId && item.entryId === requestedEntryId);
  const [viewport, setViewport] = useState(() =>
    requestedItem
      ? {
          ...savedViewport,
          centerYear:
            (requestedItem.startYear +
              (requestedItem.endYear ?? requestedItem.startYear)) /
            2,
        }
      : savedViewport,
  );
  const [query, setQuery] = useState("");
  const [visibleCategories, setVisibleCategories] =
    useState<TimelineCategory[]>(() => lanes.map((lane) => lane.id));
  const [showRelationships, setShowRelationships] = useState(true);
  const [showUncertain, setShowUncertain] = useState(true);
  const [minimumImportance, setMinimumImportance] = useState(1);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(
    requestedItem?.id ?? null,
  );
  const [composerOpen, setComposerOpen] = useState(false);
  const [prefillEntryId, setPrefillEntryId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [eraComposerOpen, setEraComposerOpen] = useState(false);
  const [editingEraId, setEditingEraId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"timeline" | "gallery" | "list">("timeline");
  const [stagePreviewOpen, setStagePreviewOpen] = useState(false);
  const [hoveredPreviewId, setHoveredPreviewId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);
  const uploadPreviewTargetRef = useRef<string | null>(null);
  const previewFileInputRef = useRef<HTMLInputElement>(null);
  const maps = useMapStore((state) => state.maps);
  const snapshots = useMapStore((state) => state.snapshots);
  const clearTimelineBinding = useMapStore((state) => state.clearTimelineBinding);
  const snapById = useMemo(() => new Map(snapshots.map((s) => [s.id, s])), [snapshots]);
  const [draggingItem, setDraggingItem] = useState<{
    id: string;
    startX: number;
    origStart: number;
    origEnd: number | null;
    deltaYears: number;
    moved: boolean;
  } | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpYear, setJumpYear] = useState("");
  const [width, setWidth] = useState(900);
  const canvasRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef(viewport);
  const persistTimerRef = useRef(0);
  const panRef = useRef<{ x: number; centerYear: number } | null>(null);
  const requestedNewFor = searchParams.get("newFor");

  useEffect(() => {
    if (!requestedNewFor) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setPrefillEntryId(requestedNewFor);
      setEditingItemId(null);
      setComposerOpen(true);
      setEraComposerOpen(false);
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("newFor");
        return next;
      }, { replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [requestedNewFor, setSearchParams]);

  useEffect(() => {
    if (!requestedItem) return;
    const next = {
      ...viewportRef.current,
      centerYear: (requestedItem.startYear + (requestedItem.endYear ?? requestedItem.startYear)) / 2,
    };
    viewportRef.current = next;
    setViewport(next);
    setSelectedId(requestedItem.id);
    setQuery("");
    setVisibleCategories(lanes.map((lane) => lane.id));
    setShowUncertain(true);
    setMinimumImportance(1);
  }, [location.key, requestedItem, lanes]);

  const allItems = useMemo(
    () => resolveTimelineItems(storedItems, entries, relationships, lanes),
    [storedItems, entries, relationships, lanes],
  );
  const normalizedQuery = query.trim().toLowerCase();
  const filteredItems = useMemo(
    () =>
      allItems.filter((item) => {
        if (item.lane === "Relationships" && !showRelationships) return false;
        if (
          item.lane !== "Relationships" &&
          !visibleCategories.includes(item.lane)
        )
          return false;
        if (!showUncertain && item.certainty !== "canon") return false;
        if (item.importance < minimumImportance) return false;
        if (!normalizedQuery) return true;
        return `${item.title} ${item.summary} ${item.tags.join(" ")}`
          .toLowerCase()
          .includes(normalizedQuery);
      }),
    [
      allItems,
      minimumImportance,
      normalizedQuery,
      showRelationships,
      showUncertain,
      visibleCategories,
    ],
  );
  const selected = allItems.find((item) => item.id === selectedId) ?? null;
  const contentWidth = Math.max(240, width - LANE_LABEL_WIDTH);
  const windowStart = viewport.centerYear - viewport.yearsPerScreen / 2;
  const windowEnd = viewport.centerYear + viewport.yearsPerScreen / 2;
  /** 将世界年份数值映射为画布上的水平像素坐标。 */
  const yearToX = (year: number) =>
    LANE_LABEL_WIDTH +
    ((year - windowStart) / viewport.yearsPerScreen) * contentWidth;
  const step = niceYearStep(viewport.yearsPerScreen);
  const ticks = useMemo(() => {
    const result: number[] = [];
    for (
      let year = Math.ceil(windowStart / step) * step;
      year <= windowEnd;
      year += step
    ) {
      result.push(Number(year.toFixed(8)));
    }
    return result;
  }, [step, windowStart, windowEnd]);

  const timelineRows = useMemo(() => {
    const names: Array<TimelineCategory | "Relationships"> = [
      ...lanes.map((lane) => lane.id).filter((category) => visibleCategories.includes(category)),
      ...(showRelationships ? (["Relationships"] as const) : []),
    ];
    return names.map((name) => {
      const laneItems = filteredItems.filter(
        (item) =>
          item.lane === name &&
          (item.endYear ?? item.startYear) >= windowStart &&
          item.startYear <= windowEnd,
      );
      const positioned = assignTracks(
        laneItems,
        (viewport.yearsPerScreen * 118) / contentWidth,
      );
      const tracks = positioned.reduce(
        (maximum, item) => Math.max(maximum, item.track + 1),
        1,
      );
      return {
        name,
        items: positioned,
        height: Math.max(72, tracks * 34 + 34),
      };
    });
  }, [
    contentWidth,
    filteredItems,
    lanes,
    showRelationships,
    viewport.yearsPerScreen,
    visibleCategories,
    windowEnd,
    windowStart,
  ]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(persistTimerRef.current);
    },
    [],
  );

  /** 更新时间线视口状态，并按需立即或防抖持久化视口参数。 */
  function updateViewport(next: TimelineViewport, persistImmediately = false) {
    viewportRef.current = next;
    setViewport(next);
    window.clearTimeout(persistTimerRef.current);
    if (persistImmediately) persistViewport(next);
    else {
      persistTimerRef.current = window.setTimeout(
        () => persistViewport(next),
        180,
      );
    }
  }

  /** 处理鼠标滚轮事件，围绕指针所在年份执行时间轴缩放。 */
  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const localX = Math.max(
      0,
      Math.min(contentWidth, event.clientX - bounds.left - LANE_LABEL_WIDTH),
    );
    const ratio = localX / contentWidth;
    const yearAtPointer = windowStart + ratio * viewport.yearsPerScreen;
    const nextSpan = Math.max(
      0.5,
      Math.min(
        10_000_000,
        viewport.yearsPerScreen * Math.exp(event.deltaY * 0.0015),
      ),
    );
    updateViewport({
      centerYear: yearAtPointer - (ratio - 0.5) * nextSpan,
      yearsPerScreen: nextSpan,
    });
  }

  /** 在非按钮区域按下指针时开始画布平移拖拽并捕获指针。 */
  function beginPan(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    panRef.current = { x: event.clientX, centerYear: viewport.centerYear };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  /** 根据指针水平位移实时更新画布中心年份以实现平移。 */
  function movePan(event: PointerEvent<HTMLDivElement>) {
    if (!panRef.current) return;
    const delta = event.clientX - panRef.current.x;
    const next = {
      ...viewport,
      centerYear:
        panRef.current.centerYear -
        (delta / contentWidth) * viewport.yearsPerScreen,
    };
    viewportRef.current = next;
    setViewport(next);
  }

  /** 结束画布平移拖拽，释放指针捕获并持久化最终视口。 */
  function endPan(event: PointerEvent<HTMLDivElement>) {
    if (!panRef.current) return;
    panRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    persistViewport(viewportRef.current);
  }

  /** 计算当前可见事件与时代的年份范围并缩放视口以完整展示全部内容。 */
  function fitTimeline() {
    if (!filteredItems.length && !eras.length) return;
    const minimum = Math.min(
      ...filteredItems.map((item) => item.startYear),
      ...eras.map((era) => era.startYear),
    );
    const maximum = Math.max(
      ...filteredItems.map((item) => item.endYear ?? item.startYear),
      ...eras.map((era) => era.endYear),
    );
    const span = Math.max(10, maximum - minimum);
    updateViewport(
      { centerYear: (minimum + maximum) / 2, yearsPerScreen: span * 1.3 },
      true,
    );
  }

  /** 按给定倍率缩放当前时间轴视口跨度并立即持久化。 */
  function zoomBy(factor: number) {
    const nextSpan = Math.max(0.5, Math.min(10_000_000, viewport.yearsPerScreen * factor));
    updateViewport({ ...viewport, yearsPerScreen: nextSpan }, true);
  }

  /** 将时间轴视口跨度设置为指定的预设年数并持久化。 */
  function setScaleSpan(span: number) {
    updateViewport({ ...viewport, yearsPerScreen: span }, true);
  }

  /** 开始拖拽时间线条目以准备调整其年份位置。 */
  function startItemDrag(event: PointerEvent<HTMLButtonElement>, item: PositionedItem) {
    if (item.source !== "entry") return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggingItem({
      id: item.id,
      startX: event.clientX,
      origStart: item.startYear,
      origEnd: item.endYear,
      deltaYears: 0,
      moved: false,
    });
  }

  /** 在拖拽时间线条目过程中计算并预览年份偏移量。 */
  function moveItemDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!draggingItem) return;
    const dx = event.clientX - draggingItem.startX;
    const moved = draggingItem.moved || Math.abs(dx) >= 4;
    if (!moved) return;
    const deltaYears = Math.round((dx / contentWidth) * viewport.yearsPerScreen);
    setDraggingItem({ ...draggingItem, deltaYears, moved: true });
  }

  /** 结束时间线条目拖拽，提交年份变更并注册撤销操作，或作为点击选中条目。 */
  function endItemDrag(event: PointerEvent<HTMLButtonElement>, item: PositionedItem) {
    if (!draggingItem) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (draggingItem.moved) {
      if (draggingItem.deltaYears !== 0) {
        const { id, origStart, origEnd, deltaYears } = draggingItem;
        updateItem(id, {
          startYear: origStart + deltaYears,
          endYear: origEnd !== null ? origEnd + deltaYears : null,
        });
        useUndoStore.getState().show(item.title, () => {
          updateItem(id, { startYear: origStart, endYear: origEnd });
        });
      }
      setSelectedId(item.id);
    } else {
      setSelectedId(item.id);
      setComposerOpen(false);
      setEraComposerOpen(false);
    }
    setDraggingItem(null);
  }

  const sortedListItems = useMemo(
    () => [...filteredItems].sort((left, right) => left.startYear - right.startYear),
    [filteredItems],
  );
  const selectedListIndex = selectedId
    ? sortedListItems.findIndex((item) => item.id === selectedId)
    : -1;
  const listItemsWindow = useProgressiveWindow(sortedListItems, {
    initialCount: 60,
    step: 60,
    resetKey: `${viewMode}:${normalizedQuery}:${visibleCategories.join(",")}:${showRelationships}:${showUncertain}:${minimumImportance}`,
    ensureIndex: selectedListIndex,
  });

  const listGroups = useMemo(() => {
    const sorted = listItemsWindow.visibleItems;
    const assignedIds = new Set<string>();
    const eraGroups = [...eras]
      .sort((left, right) => left.startYear - right.startYear)
      .map((era) => {
        const items = sorted.filter((item) => {
          const itemEnd = item.endYear ?? item.startYear;
          const overlaps = itemEnd >= era.startYear && item.startYear <= era.endYear;
          if (overlaps) assignedIds.add(item.id);
          return overlaps;
        });
        return { id: era.id, title: era.name, color: era.color, startYear: era.startYear, endYear: era.endYear, items };
      })
      .filter((group) => group.items.length > 0);
    const ungrouped = sorted.filter((item) => !assignedIds.has(item.id));
    if (ungrouped.length > 0) {
      eraGroups.push({
        id: "__outside__",
        title: t("timeline.outsideEras"),
        color: "#777780",
        startYear: 0,
        endYear: 0,
        items: ungrouped,
      });
    }
    return eraGroups;
  }, [eras, listItemsWindow.visibleItems, t]);

  /** 解析输入年份并将时间轴视口中心跳转至目标年份。 */
  function jumpToYear() {
    const parsed = Number(jumpYear);
    if (!Number.isFinite(parsed) || jumpYear.trim() === "") return;
    updateViewport({ ...viewport, centerYear: parsed }, true);
    setJumpOpen(false);
    setJumpYear("");
  }

  /** 切换指定时间线分类泳道的可见状态。 */
  function toggleCategory(category: TimelineCategory) {
    setVisibleCategories((current) =>
      current.includes(category)
        ? current.filter((candidate) => candidate !== category)
        : [...current, category],
    );
  }

  const hasVisualSnapshots = useMemo(
    () =>
      filteredItems.some((item) => {
        const snap = item.mapSnapshotId ? snapById.get(item.mapSnapshotId) : undefined;
        return Boolean(item.previewImageDataUrl || snap?.previewDataUrl || snap);
      }),
    [filteredItems, snapById],
  );

  /** 触发指定时间线事件条目的本地预览图上传选择器。 */
  function triggerPreviewUpload(itemId: string) {
    uploadPreviewTargetRef.current = itemId;
    previewFileInputRef.current?.click();
  }

  /** 跳转到地图编辑器并自动定位至该时间轴事件绑定的历史快照。 */
  function openMapSnapshot(mapId: string, snapshotId: string) {
    navigate(`/map?map=${encodeURIComponent(mapId)}&snapshot=${encodeURIComponent(snapshotId)}`);
  }

  return (
    <MotionPage className="space-y-3">
      <input
        ref={previewFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          const targetId = uploadPreviewTargetRef.current;
          event.target.value = "";
          uploadPreviewTargetRef.current = null;
          if (!file || !targetId) return;
          try {
            const url = await compressImageFileToDataUrl(file);
            updateItem(targetId, { previewImageDataUrl: url });
          } catch {
            // ignore invalid image
          }
        }}
      />
      <h1 className="sr-only">{t("nav.timeline")}</h1>
      <div className="ws-workbench">
        <div className="flex flex-wrap items-center gap-2 ws-workbench-meta">
          <span>
            {filteredItems.length} {t("timeline.records")} · {eras.length} {t("timeline.eras")}
          </span>
          <span>·</span>
          <span>
            {formatWorldYear(windowStart, locale, yearFormat)}–{formatWorldYear(windowEnd, locale, yearFormat)}
          </span>
        </div>
      </div>

      <section className="ws-viewport h-[72dvh] min-h-[30rem] lg:h-[calc(100vh-8.5rem)] lg:min-h-[620px]">
        <div className="absolute left-3 right-3 top-3 z-30 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setControlsOpen((open) => !open)}
            className="ws-floating-control flex h-9 w-9 items-center justify-center"
            aria-label={t("timeline.controls")}
            title={t("timeline.controls")}
            aria-expanded={controlsOpen}
          >
            <CalendarRange size={15} />
          </button>
          <label
            style={{ minWidth: "7.5rem" }}
            className="ws-floating-control flex h-9 min-w-0 flex-1 items-center gap-2 px-3 sm:max-w-60"
          >
            <Search size={14} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("timeline.search")}
              aria-label={t("timeline.search")}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-muted)]"
                aria-label={t("entries.clearSearch")}
                title={t("entries.clearSearch")}
              >
                <X size={13} />
              </button>
            ) : null}
          </label>
          <LayoutGroup id="timeline-view-mode">
            <div className="ws-floating-control inline-flex items-center p-0.5">
              {([
                { id: "timeline" as const, label: t("timeline.viewTimeline"), icon: CalendarRange },
                { id: "gallery" as const, label: t("timeline.viewGallery"), icon: LayoutGrid },
                { id: "list" as const, label: t("timeline.viewList"), icon: List },
              ]).map((mode) => {
                const active = viewMode === mode.id;
                const Icon = mode.icon;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setViewMode(mode.id)}
                    aria-pressed={active}
                    className={`relative flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors ${active ? "text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="timeline-view-pill"
                        transition={reduceMotion ? { duration: 0 } : swissSpring}
                        className="ws-pill-glide rounded-lg"
                      />
                    ) : null}
                    <Icon size={13} className="relative z-10" />
                    <span className="relative z-10 hidden sm:inline">{mode.label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
          <button
            type="button"
            onClick={() => setStagePreviewOpen((open) => !open)}
            aria-pressed={stagePreviewOpen}
            className={`ws-floating-control flex h-9 items-center gap-1.5 px-2.5 text-xs font-semibold ${stagePreviewOpen || hasVisualSnapshots ? "text-[var(--text)]" : "text-[var(--text-muted)]"}`}
            title={t("timeline.stagePreviewToggle")}
          >
            <ImageIcon size={14} />
            <span className="hidden md:inline">{t("timeline.stagePreviewToggle")}</span>
          </button>
          <details className="group relative">
            <summary className="ws-button-primary flex h-9 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-xs font-semibold">
              <Plus size={14} />
              {t("timeline.add")}
            </summary>
            <div className="ws-dropdown-surface ws-popover-enter absolute right-0 top-[calc(100%+.4rem)] z-40 w-44 origin-top-right p-1.5">
              <button type="button" onClick={(event) => { setPrefillEntryId(null); setEditingItemId(null); setComposerOpen(true); setEraComposerOpen(false); const details = event.currentTarget.closest("details"); if (details) details.open = false; }} className="ws-dropdown-item w-full px-3 py-2 text-left text-xs">{t("timeline.recordEvent")}</button>
              <button type="button" onClick={(event) => { setEditingEraId(null); setEraComposerOpen(true); setComposerOpen(false); const details = event.currentTarget.closest("details"); if (details) details.open = false; }} className="ws-dropdown-item w-full px-3 py-2 text-left text-xs">{t("timeline.defineEra")}</button>
            </div>
          </details>
        </div>

        {controlsOpen ? (
          <TimelineControls
            visibleCategories={visibleCategories}
            lanes={lanes}
            toggleCategory={toggleCategory}
            createLane={(name, color) => {
              const id = createLane(name, color);
              setVisibleCategories((current) => [...current, id]);
            }}
            updateLane={updateLane}
            deleteLane={(id) => {
              deleteLane(id);
              setVisibleCategories((current) => current.filter((candidate) => candidate !== id));
            }}
            moveLane={moveLane}
            yearFormat={yearFormat}
            setYearFormat={setYearFormat}
            showRelationships={showRelationships}
            setShowRelationships={setShowRelationships}
            showUncertain={showUncertain}
            setShowUncertain={setShowUncertain}
            minimumImportance={minimumImportance}
            setMinimumImportance={setMinimumImportance}
            eras={eras}
            editEra={(id) => {
              setEditingEraId(id);
              setEraComposerOpen(true);
              setComposerOpen(false);
              setControlsOpen(false);
            }}
            deleteEra={(id) => {
              const era = eras.find((item) => item.id === id);
              if (era) removeTimelineEraWithUndo(id, era.name);
            }}
          />
        ) : null}

        {viewMode === "gallery" ? (
          <div className="absolute inset-0 overflow-y-auto px-4 pb-10 pt-16 sm:px-6">
            <TimelineGalleryView
              items={filteredItems}
              eras={eras}
              yearFormat={yearFormat}
              maps={maps}
              snapshots={snapshots}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                setComposerOpen(false);
                setEraComposerOpen(false);
              }}
              onEdit={(id) => {
                setEditingItemId(id);
                setComposerOpen(true);
                setEraComposerOpen(false);
              }}
              onOpenMapSnapshot={openMapSnapshot}
              onUploadPreview={triggerPreviewUpload}
              onPreviewLightbox={(src, title) => setLightbox({ src, title })}
            />
          </div>
        ) : viewMode === "list" ? (
          <div className="absolute inset-0 overflow-y-auto px-4 pb-10 pt-16 sm:px-6">
            {listGroups.length === 0 ? (
              <div className="ws-empty-state flex min-h-[18rem] flex-col items-center justify-center">
                <CalendarRange className="text-[var(--text-faint)]" size={28} />
                <p className="mt-4 text-sm font-semibold">{t("timeline.unwritten")}</p>
                <p className="mt-2 max-w-sm text-xs leading-5 text-[var(--text-muted)]">{t("timeline.unwrittenHelp")}</p>
              </div>
            ) : (
              <div className="mx-auto max-w-4xl space-y-6">
                {listGroups.map((group) => (
                  <div key={group.id} className="space-y-2">
                    <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: group.color }} />
                      <h3 className="ws-display text-lg font-semibold">{group.title}</h3>
                      {group.id !== "__outside__" ? (
                        <span className="text-xs tabular-nums text-[var(--text-faint)]">
                          {formatWorldYear(group.startYear, locale, yearFormat)} – {formatWorldYear(group.endYear, locale, yearFormat)}
                        </span>
                      ) : null}
                      <span className="ml-auto text-xs tabular-nums text-[var(--text-faint)]">{group.items.length}</span>
                    </div>
                    <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface-solid)]">
                      {group.items.map((item) => {
                        const snap = item.mapSnapshotId ? snapById.get(item.mapSnapshotId) : undefined;
                        const thumbSrc = item.previewImageDataUrl || snap?.previewDataUrl || null;
                        return (
                        <div
                          key={item.id}
                          className={`flex items-start gap-3 px-4 py-3 transition hover:bg-[var(--surface-muted)] ${selectedId === item.id ? "bg-[var(--accent-soft)]" : ""}`}
                        >
                          {thumbSrc ? (
                            <button
                              type="button"
                              onClick={() => setLightbox({ src: thumbSrc, title: item.title })}
                              style={{ cursor: "zoom-in" }}
                              aria-label={item.title}
                              className="shrink-0 overflow-hidden rounded-lg border border-[var(--border)]"
                            >
                              <img
                                src={thumbSrc}
                                alt={item.title}
                                className="h-12 w-20 object-cover"
                              />
                            </button>
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(item.id);
                                setComposerOpen(false);
                                setEraComposerOpen(false);
                              }}
                              className="flex w-full items-start gap-3 text-left"
                            >
                              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-sm text-[var(--text)]">{item.title}</span>
                                  <span className="text-xs tabular-nums text-[var(--text-faint)]">
                                    {formatWorldYear(item.startYear, locale, yearFormat)}
                                    {item.endYear !== null ? ` – ${formatWorldYear(item.endYear, locale, yearFormat)}` : ""}
                                  </span>
                                </span>
                                {item.summary ? <span className="mt-1 block line-clamp-2 text-xs text-[var(--text-muted)]">{item.summary}</span> : null}
                              </span>
                            </button>
                            {snap && item.mapId ? (
                              <button
                                type="button"
                                onClick={() => openMapSnapshot(item.mapId!, snap.id)}
                                className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-strong)]"
                              >
                                <ExternalLink size={10} />
                                {t("timeline.openSnapshotOnMap")}
                              </button>
                            ) : null}
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <ProgressiveWindowFooter
                  hasMore={listItemsWindow.hasMore}
                  remainingCount={listItemsWindow.remainingCount}
                  onShowMore={listItemsWindow.showMore}
                  onShowAll={listItemsWindow.showAll}
                  sentinelRef={listItemsWindow.sentinelRef}
                />
              </div>
            )}
          </div>
        ) : (
        <div
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={beginPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          className="absolute inset-0 cursor-grab overflow-auto pt-16 active:cursor-grabbing"
        >
          <div
            className="relative min-h-full select-none"
            style={{ minWidth: 620 }}
          >
            <div className="sticky top-0 z-20 h-12 border-y border-[var(--border)] bg-[color-mix(in_srgb,var(--surface-solid)_92%,transparent)] backdrop-blur">
              <div className="absolute inset-y-0 left-0 flex w-[118px] items-center px-3 text-[10px] font-semibold uppercase tracking-[.16em] text-[var(--text-faint)]">
                {t("timeline.worldYear")}
              </div>
              {ticks.map((tick) => (
                <div
                  key={tick}
                  className="absolute inset-y-0 border-l border-[var(--border)]"
                  style={{ left: yearToX(tick) }}
                >
                  <span className="absolute left-2 top-3 whitespace-nowrap text-[10px] text-[var(--text-faint)]">
                    {formatWorldYear(tick, locale, yearFormat)}
                  </span>
                </div>
              ))}
            </div>

            <div className="relative h-10 border-b border-[var(--border)] bg-[var(--surface-muted)]/40">
              <div className="absolute inset-y-0 left-0 z-10 flex w-[118px] items-center border-r border-[var(--border)] bg-[var(--surface-solid)]/90 px-3 text-[10px] font-semibold uppercase tracking-[.14em] text-[var(--text-faint)]">
                {t("timeline.historicalEras")}
              </div>
              {eras
                .filter(
                  (era) =>
                    era.endYear >= windowStart && era.startYear <= windowEnd,
                )
                .map((era) => {
                  const left = yearToX(Math.max(era.startYear, windowStart));
                  const right = yearToX(Math.min(era.endYear, windowEnd));
                  return (
                    <button
                      type="button"
                      key={era.id}
                      onClick={() => {
                        setEditingEraId(era.id);
                        setEraComposerOpen(true);
                        setComposerOpen(false);
                      }}
                      className="absolute inset-y-1 flex items-center overflow-hidden rounded px-2 text-left text-[10px] font-semibold transition hover:brightness-105"
                      style={{
                        left,
                        width: Math.max(2, right - left),
                        color: "var(--text)",
                        background: `color-mix(in srgb, ${era.color} 25%, transparent)`,
                        borderLeft: `2px solid ${era.color}`,
                      }}
                      title={`${era.name}: ${formatWorldYear(era.startYear, locale, yearFormat)}–${formatWorldYear(era.endYear, locale, yearFormat)}`}
                    >
                      <span className="truncate">{era.name}</span>
                    </button>
                  );
                })}
            </div>

            {timelineRows.map((lane) => (
              <div
                key={lane.name}
                className="relative border-b border-[var(--border)]"
                style={{ height: lane.height }}
              >
                <div className="absolute inset-y-0 left-0 z-10 flex w-[118px] items-start gap-2 border-r border-[var(--border)] bg-[color-mix(in_srgb,var(--surface-solid)_88%,transparent)] px-3 pt-4 text-xs text-[var(--text-muted)]">
                  <span
                    className="mt-1 h-2 w-2 rounded-full"
                    style={{
                      background:
                        lane.name === "Relationships"
                          ? "#777780"
                          : lanes.find((candidate) => candidate.id === lane.name)?.color ?? "#777780",
                    }}
                  />
                  {lane.name === "Relationships" ? t("timeline.relationships") : (() => { const definition = lanes.find((candidate) => candidate.id === lane.name); return definition && definition.id === definition.name && ["Politics & Power", "Conflict", "Culture & Faith", "Exploration", "Catastrophe", "Lives", "Other"].includes(definition.id) ? t(`timeline.category.${definition.id}`) : definition?.name ?? lane.name; })()}
                </div>
                {ticks.map((tick) => (
                  <div
                    key={tick}
                    className="pointer-events-none absolute inset-y-0 border-l border-[var(--border)] opacity-60"
                    style={{ left: yearToX(tick) }}
                  />
                ))}
                {lane.items.map((item) => {
                  const previewDelta = draggingItem?.id === item.id && draggingItem.moved ? draggingItem.deltaYears : 0;
                  const displayStart = item.startYear + previewDelta;
                  const displayEnd = item.endYear === null ? null : item.endYear + previewDelta;
                  const left = yearToX(displayStart);
                  const end = displayEnd === null ? null : yearToX(displayEnd);
                  const rangeWidth =
                    end === null ? 0 : Math.max(12, end - left);
                  const draggable = item.source === "entry";
                  const snap = item.mapSnapshotId ? snapById.get(item.mapSnapshotId) : undefined;
                  const thumbSrc = item.previewImageDataUrl || snap?.previewDataUrl || null;
                  const hasMapSnap = Boolean(snap);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => {
                        if (thumbSrc) setHoveredPreviewId(item.id);
                      }}
                      onMouseLeave={() => {
                        if (hoveredPreviewId === item.id) setHoveredPreviewId(null);
                      }}
                      onPointerDown={(event) => startItemDrag(event, item)}
                      onPointerMove={moveItemDrag}
                      onPointerUp={(event) => endItemDrag(event, item)}
                      onPointerCancel={() => setDraggingItem(null)}
                      onKeyDown={(event) => {
                        if (!draggable || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
                        event.preventDefault();
                        const step = (event.shiftKey ? 10 : 1) * (event.key === "ArrowRight" ? 1 : -1);
                        const prevStart = item.startYear;
                        const prevEnd = item.endYear;
                        updateItem(item.id, {
                          startYear: prevStart + step,
                          endYear: prevEnd !== null ? prevEnd + step : null,
                        });
                        useUndoStore.getState().show(item.title, () => {
                          updateItem(item.id, { startYear: prevStart, endYear: prevEnd });
                        });
                      }}
                      onClick={() => {
                        if (draggable) return;
                        setSelectedId(item.id);
                        setComposerOpen(false);
                        setEraComposerOpen(false);
                      }}
                      className={`absolute z-10 flex items-center gap-1.5 overflow-hidden rounded-md border px-2 text-left text-[10px] shadow-sm transition hover:z-20 hover:brightness-105 ${item.importance >= 4 ? "font-semibold" : "font-medium"} ${selectedId === item.id ? "ring-2 ring-[var(--text)]/40" : ""}`}
                      style={{
                        left: end === null ? left - 5 : left,
                        top: 10 + item.track * 34,
                        width: end === null ? 148 : Math.max(rangeWidth, thumbSrc ? 54 : rangeWidth),
                        maxWidth: end === null ? 148 : undefined,
                        height: 23 + item.importance,
                        background: `color-mix(in srgb, ${item.color} 24%, var(--surface-solid))`,
                        borderColor: item.color,
                        borderStyle:
                          item.certainty === "canon" ? "solid" : "dashed",
                        opacity: item.certainty === "legendary" ? 0.72 : 1,
                        color: "var(--text)",
                        cursor: draggable ? "ew-resize" : undefined,
                      }}
                      title={`${item.title} · ${formatWorldYear(displayStart, locale, yearFormat)}${draggable ? ` · ${t("timeline.dragHint")}` : ""}`}
                    >
                      {thumbSrc ? (
                        <img src={thumbSrc} alt="" className="h-4 w-6 shrink-0 rounded-sm object-cover" />
                      ) : hasMapSnap ? (
                        <MapIcon size={11} className="shrink-0 text-[var(--accent)]" />
                      ) : null}
                      <span className="truncate">{item.title}</span>
                    </button>
                  );
                })}
              </div>
            ))}

            {!filteredItems.length ? (
              <div className="ws-empty-state flex min-h-[18rem] flex-col items-center justify-center">
                <CalendarRange className="text-[var(--text-faint)]" size={28} />
                <p className="mt-4 text-sm font-semibold">
                  {t("timeline.unwritten")}
                </p>
                <p className="mt-2 max-w-sm text-xs leading-5 text-[var(--text-muted)]">
                  {t("timeline.unwrittenHelp")}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingItemId(null);
                    setComposerOpen(true);
                  }}
                  className="ws-button-primary mt-4 rounded-full px-4 py-2 text-xs font-semibold"
                >
                  {t("timeline.recordFirst")}
                </button>
              </div>
            ) : null}
          </div>
        </div>
        )}

        {viewMode === "timeline" ? (
        <div className="ws-floating-control absolute bottom-3 left-1/2 z-30 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center whitespace-nowrap">
          <button
            type="button"
            onClick={() => zoomBy(1.35)}
            className="flex h-9 w-9 items-center justify-center rounded-l-[inherit] hover:bg-[var(--surface-muted)]"
            aria-label={t("canvas.zoomOut")}
            title={t("canvas.zoomOut")}
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            onClick={fitTimeline}
            className="flex h-9 items-center gap-2 border-x border-[var(--border)] px-3 text-xs hover:bg-[var(--surface-muted)]"
          >
            <Maximize2 size={14} />
            {t("timeline.fit")}
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.74)}
            className="flex h-9 w-9 items-center justify-center hover:bg-[var(--surface-muted)]"
            aria-label={t("canvas.zoomIn")}
            title={t("canvas.zoomIn")}
          >
            <ZoomIn size={14} />
          </button>
          <div className="hidden items-center border-l border-[var(--border)] sm:flex">
            {([
              { span: 10, label: t("timeline.scale10y") },
              { span: 100, label: t("timeline.scale100y") },
              { span: 1000, label: t("timeline.scale1000y") },
            ]).map((preset) => (
              <button
                key={preset.span}
                type="button"
                onClick={() => setScaleSpan(preset.span)}
                className="h-9 px-2 text-[11px] font-semibold tabular-nums text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="relative border-l border-[var(--border)]">
            <button
              type="button"
              onClick={() => setJumpOpen((open) => !open)}
              aria-label={t("timeline.jumpToYear")}
              title={t("timeline.jumpToYear")}
              className="flex h-9 items-center gap-1.5 rounded-r-[inherit] px-3 text-xs hover:bg-[var(--surface-muted)]"
              aria-expanded={jumpOpen}
            >
              <CalendarRange size={13} />
              <span className="hidden sm:inline">{t("timeline.jumpToYear")}</span>
            </button>
            {jumpOpen ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  jumpToYear();
                }}
                className="ws-dropdown-surface ws-popover-enter absolute bottom-[calc(100%+.5rem)] right-0 z-40 flex flex-col gap-2 p-2"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    autoFocus
                    value={jumpYear}
                    onChange={(event) => setJumpYear(event.target.value)}
                    placeholder="0"
                    aria-label={t("timeline.jumpToYear")}
                    className="ws-input h-8 w-24 rounded-md px-2 text-xs"
                  />
                  <button type="submit" className="ws-button-primary h-8 rounded-md px-2.5 text-xs font-semibold">
                    {t("common.confirm")}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-1 border-t border-[var(--border)] pt-1.5 sm:hidden">
                  {([
                    { span: 10, label: t("timeline.scale10y") },
                    { span: 100, label: t("timeline.scale100y") },
                    { span: 1000, label: t("timeline.scale1000y") },
                  ]).map((preset) => (
                    <button
                      key={preset.span}
                      type="button"
                      onClick={() => {
                        setScaleSpan(preset.span);
                        setJumpOpen(false);
                      }}
                      className="h-7 flex-1 rounded-md bg-[var(--surface-muted)] px-2 text-[11px] font-semibold tabular-nums text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </form>
            ) : null}
          </div>
        </div>
        ) : null}

        {composerOpen ? (
          <motion.div
            key="timeline-composer"
            initial={reduceMotion ? false : sheetPanel.initial}
            animate={sheetPanel.animate}
            transition={reduceMotion ? { duration: 0 } : sheetPanel.transition}
            className="ws-sheet-overlay z-40"
          >
            <TimelineComposer
              key={editingItemId ?? prefillEntryId ?? "new"}
              entries={entries}
              lanes={lanes}
              initialItem={editingItemId ? storedItems.find((item) => item.id === editingItemId) : undefined}
              defaultEntryId={editingItemId ? undefined : prefillEntryId ?? undefined}
              createItem={createItem}
              updateItem={updateItem}
              close={() => {
                setComposerOpen(false);
                setEditingItemId(null);
                setPrefillEntryId(null);
              }}
              created={(id, year) => {
                setSelectedId(id);
                setComposerOpen(false);
                setEditingItemId(null);
                setPrefillEntryId(null);
                if (year < windowStart || year > windowEnd)
                  updateViewport({ ...viewport, centerYear: year }, true);
              }}
            />
          </motion.div>
        ) : eraComposerOpen ? (
          <motion.div
            key="timeline-era-composer"
            initial={reduceMotion ? false : sheetPanel.initial}
            animate={sheetPanel.animate}
            transition={reduceMotion ? { duration: 0 } : sheetPanel.transition}
            className="ws-sheet-overlay z-40"
          >
            <EraComposer
              key={editingEraId ?? "new"}
              initialEra={editingEraId ? eras.find((era) => era.id === editingEraId) : undefined}
              createEra={createEra}
              updateEra={updateEra}
              close={() => {
                setEraComposerOpen(false);
                setEditingEraId(null);
              }}
            />
          </motion.div>
        ) : selected ? (
          <motion.div
            key="timeline-details"
            initial={reduceMotion ? false : sheetPanel.initial}
            animate={sheetPanel.animate}
            transition={reduceMotion ? { duration: 0 } : sheetPanel.transition}
            className="ws-sheet-overlay z-40"
          >
            <TimelineDetails
              item={selected}
              yearFormat={yearFormat}
              laneName={(() => {
                const lane = lanes.find((candidate) => candidate.id === selected.lane);
                return lane && isDefaultTimelineLane(lane) ? t(`timeline.category.${lane.id}`) : lane?.name ?? selected.lane;
              })()}
              relationships={relationships}
              editItem={selected.source === "entry" ? () => {
                setEditingItemId(selected.id);
                setComposerOpen(true);
                setEraComposerOpen(false);
              } : undefined}
              deleteItem={(id) => {
                clearTimelineBinding(id);
                removeTimelineItemWithUndo(id, selected.title);
              }}
              updatePreviewImage={selected.source === "entry" ? (dataUrl) => updateItem(selected.id, { previewImageDataUrl: dataUrl }) : undefined}
              openMapSnapshot={openMapSnapshot}
              openLightbox={(src, title) => setLightbox({ src, title })}
              close={() => setSelectedId(null)}
              openEntry={() =>
                selected.entryId && navigate(`/entries/${selected.entryId}`)
              }
              openGraph={() =>
                selected.focusEntryId
                  ? navigate(`/graph?mode=local&focus=${selected.focusEntryId}&year=${encodeURIComponent(String(selected.startYear))}`)
                  : navigate(`/graph?year=${encodeURIComponent(String(selected.startYear))}`)
              }
            />
          </motion.div>
        ) : null}
        {/* 悬停缩略图浮层预览 */}
        {viewMode === "timeline" && hoveredPreviewId ? (() => {
          const item = filteredItems.find((i) => i.id === hoveredPreviewId);
          const snap = item?.mapSnapshotId ? snapById.get(item.mapSnapshotId) : undefined;
          const src = item?.previewImageDataUrl || snap?.previewDataUrl || null;
          if (!item || !src) return null;
          return (
            <div className="pointer-events-none absolute bottom-16 left-4 z-30 w-60 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] shadow-2xl">
              <img src={src} alt={item.title} className="w-full object-cover" style={{ aspectRatio: "16 / 9" }} />
              <div className="p-2 text-xs">
                <p className="truncate font-bold text-[var(--text)]">{item.title}</p>
                <p className="text-xs text-[var(--text-faint)]">
                  {formatWorldYear(item.startYear, locale, yearFormat)}
                </p>
              </div>
            </div>
          );
        })() : null}
      </section>

      {stagePreviewOpen ? (
        <TimelineStagePreview
          items={filteredItems}
          selectedId={selectedId}
          yearFormat={yearFormat}
          maps={maps}
          snapshots={snapshots}
          onSelectItem={(item) => {
            setSelectedId(item.id);
            if (item.startYear < windowStart || item.startYear > windowEnd) {
              updateViewport({ ...viewport, centerYear: item.startYear }, true);
            }
          }}
          onOpenMapSnapshot={openMapSnapshot}
          onClose={() => setStagePreviewOpen(false)}
        />
      ) : null}

      {lightbox ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setLightbox(null)}
        >
          <div
            style={{ maxHeight: "90vh" }}
            className="relative max-w-4xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-solid)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img src={lightbox.src} alt={lightbox.title} style={{ maxHeight: "80vh" }} className="w-auto object-contain" />
            <div className="flex items-center justify-between px-4 py-2.5 text-sm font-semibold">
              <span>{lightbox.title}</span>
              <button type="button" onClick={() => setLightbox(null)} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--surface-muted)]">
                <X size={16} />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </MotionPage>
  );
}
