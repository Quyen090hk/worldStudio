import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";
import {
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  FileImage,
  ImageUp,
  Layers,
  MapPin,
  Minus,
  Paintbrush,
  Pencil,
  Plus,
  Route,
  Search,
  Sparkles,
  Swords,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useSearchParams } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { MotionPage } from "../../shared/components/MotionPage";
import { SelectMenu } from "../../shared/components/SelectMenu";
import { useSoftDialog } from "../../shared/components/softDialogContext";
import { useI18n } from "../../shared/i18n";
import { swissSpring } from "../../shared/motion/presets";
import { cloneStageBundle, resolveActiveStageBundle, useMapStore } from "./stores/useMapStore";
import { useEntryStore } from "../entries/stores/useEntryStore";
import type {
  MapGenerationConfig,
  MapScale,
  MapViewStyle,
  MarkerCategory,
} from "./types";
import {
  CATEGORY_GLYPH as categoryGlyph,
  MAP_CATEGORIES as categories,
  MAP_COLORS as colors,
} from "./mapOptions";
import { loadMapImage } from "./utils/mapImageStorage";
import { deleteMapWithImage, replaceMapImage } from "./actions/mapImageActions";
import { CreateMapDialog } from "./components/CreateMapDialog";
import { GenerateMapDialog } from "./components/GenerateMapDialog";
import { InteractiveMapOverlay, type MapEditorTool } from "./components/InteractiveMapOverlay";
import { MapMarkerPanel } from "./components/MapMarkerPanel";
import { MapSnapshotBar } from "./components/MapSnapshotBar";
import { ProvinceEditorPanel } from "./components/ProvinceEditorPanel";
import { generateProceduralMapInWorker } from "./generator/runMapGeneratorWorker";
import { renderSnapshotThumbnailDataUrl } from "./generator/renderMapCanvas";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { useUndoStore } from "../../shared/undo/useUndoStore";

const VIEW_STYLES: MapViewStyle[] = ["hybrid", "political", "terrain", "biome"];

/** 世界地图集页面组件，集成本地上传底图与程序化生成小说地图编辑器、交战区主动标注与时间轴历史快照联动。 */
export function MapPage() {
  const store = useMapStore(
    useShallow((state) => ({
      maps: state.maps,
      activeMapId: state.activeMapId,
      layers: state.layers,
      markers: state.markers,
      connections: state.connections,
      generatedMaps: state.generatedMaps,
      snapshots: state.snapshots,
      activeSnapshotByMap: state.activeSnapshotByMap,
    })),
  );
  const activeWorldId = useWorldRegistryStore((state) => state.activeWorldId);
  const entries = useEntryStore((state) => state.entries);
  const entryTitleById = useMemo(
    () => new Map(entries.map((entry) => [entry.id, entry.title])),
    [entries],
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useI18n();
  const dialog = useSoftDialog();
  const viewportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const baseImageElRef = useRef<HTMLImageElement | null>(null);
  const imageOperationRef = useRef<AbortController | null>(null);
  const generateAbortRef = useRef<AbortController | null>(null);
  const previewSyncTimerRef = useRef<number>(0);
  const dragRef = useRef<{
    x: number;
    y: number;
    ox: number;
    oy: number;
  } | null>(null);

  const requestedMap = store.maps.find(
    (map) => map.id === searchParams.get("map"),
  );
  const requestedMarkerId = searchParams.get("marker");
  const requestedSnapshotId = searchParams.get("snapshot");
  const requestedProvinceId = searchParams.get("province");
  const activeMap =
    requestedMap ??
    store.maps.find((map) => map.id === store.activeMapId) ??
    store.maps[0] ??
    null;
  const activeMapId = activeMap?.id ?? "";
  const activeMapName = activeMap?.name ?? "";

  // 当通过深链接携带 ?map= 或 ?snapshot= 访问时同步激活对应地图与历史快照
  const mapParam = searchParams.get("map");
  const lastSyncedMapParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (!mapParam) {
      lastSyncedMapParamRef.current = null;
      return;
    }
    if (requestedMap && lastSyncedMapParamRef.current !== requestedMap.id) {
      lastSyncedMapParamRef.current = requestedMap.id;
      if (requestedMap.id !== store.activeMapId) {
        useMapStore.getState().setActiveMap(requestedMap.id);
      }
    }
  }, [mapParam, requestedMap, store.activeMapId]);

  useEffect(() => {
    if (!activeMapId || !requestedSnapshotId) return;
    const exists = store.snapshots.some(
      (snap) => snap.id === requestedSnapshotId && snap.mapId === activeMapId,
    );
    if (exists && store.activeSnapshotByMap[activeMapId] !== requestedSnapshotId) {
      useMapStore.getState().setActiveSnapshot(activeMapId, requestedSnapshotId);
    }
  }, [activeMapId, requestedSnapshotId, store.activeSnapshotByMap, store.snapshots]);

  const stageInfo = useMemo(
    () =>
      activeMapId
        ? resolveActiveStageBundle(
            {
              generatedMaps: store.generatedMaps,
              snapshots: store.snapshots,
              activeSnapshotByMap: store.activeSnapshotByMap,
            },
            activeMapId,
          )
        : { generated: null, snapshot: null, bundle: null },
    [activeMapId, store.activeSnapshotByMap, store.generatedMaps, store.snapshots],
  );
  const isGeneratedMap = Boolean(stageInfo.generated && stageInfo.bundle);
  const mapSnapshots = useMemo(
    () => (activeMapId ? store.snapshots.filter((s) => s.mapId === activeMapId) : []),
    [activeMapId, store.snapshots],
  );

  const mapLayers = useMemo(
    () => (activeMapId ? store.layers.filter((layer) => layer.mapId === activeMapId) : []),
    [activeMapId, store.layers],
  );
  const mapMarkers = useMemo(
    () => (activeMapId ? store.markers.filter((marker) => marker.mapId === activeMapId) : []),
    [activeMapId, store.markers],
  );
  const mapConnections = useMemo(
    () => (activeMapId ? store.connections.filter((connection) => connection.mapId === activeMapId) : []),
    [activeMapId, store.connections],
  );
  const markerCountsByMap = useMemo(() => {
    const counts = new Map<string, number>();
    store.markers.forEach((marker) => counts.set(marker.mapId, (counts.get(marker.mapId) ?? 0) + 1));
    return counts;
  }, [store.markers]);
  const markerCountsByLayer = useMemo(() => {
    const counts = new Map<string, number>();
    mapMarkers.forEach((marker) => counts.set(marker.layerId, (counts.get(marker.layerId) ?? 0) + 1));
    return counts;
  }, [mapMarkers]);
  const [draggingMarker, setDraggingMarker] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const markersById = useMemo(() => {
    const entries = mapMarkers.map((marker) =>
      draggingMarker && draggingMarker.id === marker.id
        ? [marker.id, { ...marker, x: draggingMarker.x, y: draggingMarker.y }] as const
        : [marker.id, marker] as const,
    );
    return new Map(entries);
  }, [draggingMarker, mapMarkers]);
  const deepLinkedMarkerId = mapMarkers.some(
    (marker) => marker.id === requestedMarkerId,
  )
    ? requestedMarkerId
    : null;

  const [panel, setPanel] = useState<"maps" | "layers" | "markers">("maps");
  const reduceMotion = useReducedMotion();
  const [mobilePanelOpen, setMobilePanelOpen] = useState(true);
  const [mapDialogMode, setMapDialogMode] = useState<"create" | "edit" | null>(null);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(null);
  const [hoveredProvinceId, setHoveredProvinceId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(true);
  const [editorTool, setEditorTool] = useState<MapEditorTool>("select");
  const [brushStateId, setBrushStateId] = useState<string>("");
  const [autoMarkWarzoneOnOwnerChange, setAutoMarkWarzoneOnOwnerChange] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [routeDrawing, setRouteDrawing] = useState(false);
  const [routeFromId, setRouteFromId] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<MarkerCategory | "All">(
    "All",
  );
  const [eraYear, setEraYear] = useState<string>("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState("");
  const [imageError, setImageError] = useState("");
  const [imageRevision, setImageRevision] = useState(0);
  const [imageBusy, setImageBusy] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!activeMapId) return;
    let cancelled = false;
    let url: string | null = null;
    void Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setImageUrl(null);
        setImageName("");
        setImageError("");
        setSelectedId(deepLinkedMarkerId);
        setSelectedProvinceId(null);
        setHoveredProvinceId(null);
        setPlacing(false);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        return loadMapImage(activeMapId);
      })
      .then((blob) => {
        if (blob && !cancelled) {
          url = URL.createObjectURL(blob);
          setImageUrl(url);
          setImageName(activeMapName);
        }
      })
      .catch(() => { if (!cancelled) setImageError(t("map.imageLoadError")); });
    return () => {
      cancelled = true;
      imageOperationRef.current?.abort();
      imageOperationRef.current = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [activeMapId, activeMapName, activeWorldId, deepLinkedMarkerId, imageRevision, t]);

  useEffect(
    () => () => {
      window.clearTimeout(previewSyncTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!activeMapId || !requestedProvinceId || !stageInfo.generated) return;
    const geom = stageInfo.generated.provinces.find((p) => p.id === requestedProvinceId);
    if (!geom) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setSelectedId(null);
      setSelectedProvinceId(geom.id);
      if (viewportRef.current && stageInfo.generated) {
        const bounds = viewportRef.current.getBoundingClientRect();
        if (bounds.width > 0 && bounds.height > 0) {
          const targetZoom = 1.35;
          const pxRatio = geom.center[0] / stageInfo.generated.width;
          const pyRatio = geom.center[1] / stageInfo.generated.height;
          setZoom(targetZoom);
          setOffset({
            x: bounds.width / 2 - pxRatio * bounds.width * targetZoom,
            y: bounds.height / 2 - pyRatio * bounds.height * targetZoom,
          });
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeMapId, requestedProvinceId, stageInfo.generated]);

  // 确保涂刷器默认国家合法
  const effectiveBrushStateId = useMemo(() => {
    const states = stageInfo.bundle?.states ?? [];
    if (brushStateId && states.some((s) => s.id === brushStateId)) return brushStateId;
    return states[0]?.id ?? "";
  }, [brushStateId, stageInfo.bundle]);

  const visibleLayerIds = useMemo(
    () => new Set(mapLayers.filter((layer) => layer.visible).map((layer) => layer.id)),
    [mapLayers],
  );
  const visibleMarkers = useMemo(() => {
    const term = query.trim().toLowerCase();
    const year = eraYear === "" ? null : Number(eraYear);
    return mapMarkers.filter((marker) => {
      const matchesText =
        !term ||
        `${marker.title} ${marker.description} ${marker.category}`
          .toLowerCase()
          .includes(term);
      const matchesCategory =
        categoryFilter === "All" || marker.category === categoryFilter;
      const matchesEra =
        year === null ||
        ((marker.startYear === null || marker.startYear <= year) &&
          (marker.endYear === null || marker.endYear >= year));
      return (
        visibleLayerIds.has(marker.layerId) &&
        matchesText &&
        matchesCategory &&
        matchesEra
      );
    });
  }, [categoryFilter, eraYear, mapMarkers, query, visibleLayerIds]);
  const visibleIds = useMemo(
    () => new Set(visibleMarkers.map((marker) => marker.id)),
    [visibleMarkers],
  );
  const visibleConnections = useMemo(
    () => mapConnections.flatMap((connection) => {
      if (!visibleIds.has(connection.fromMarkerId) || !visibleIds.has(connection.toMarkerId)) return [];
      const from = markersById.get(connection.fromMarkerId);
      const to = markersById.get(connection.toMarkerId);
      return from && to ? [{ connection, from, to }] : [];
    }),
    [mapConnections, markersById, visibleIds],
  );

  const warzoneCount = useMemo(() => {
    if (!stageInfo.bundle) return 0;
    return Object.values(stageInfo.bundle.provinces).filter(
      (p) => p.status === "warzone" || p.status === "besieged",
    ).length;
  }, [stageInfo.bundle]);

  const stateById = useMemo(
    () => new Map((stageInfo.bundle?.states ?? []).map((s) => [s.id, s])),
    [stageInfo.bundle],
  );
  const matchedProvinces = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!isGeneratedMap || !stageInfo.generated || !stageInfo.bundle || !term) return [];
    return stageInfo.generated.provinces.filter((geom) => {
      const st = stageInfo.bundle!.provinces[geom.id];
      const ownerName = st?.ownerStateId ? (stateById.get(st.ownerStateId)?.name ?? "") : "";
      const text = `${st?.name ?? geom.name} ${st?.capitalName ?? geom.capitalName} ${st?.description ?? ""} ${ownerName}`.toLowerCase();
      return text.includes(term);
    });
  }, [isGeneratedMap, query, stageInfo.bundle, stageInfo.generated, stateById]);
  const highlightedProvinceIds = useMemo(
    () => new Set(matchedProvinces.map((geom) => geom.id)),
    [matchedProvinces],
  );

  /** 重置地图视图缩放比例与偏移量。 */
  function resetView() {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }
  /** 切换当前激活地图并清理 URL 查询参数中的深链接定位。 */
  function selectMap(mapId: string) {
    useMapStore.getState().setActiveMap(mapId);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("map");
      next.delete("marker");
      next.delete("snapshot");
      next.delete("province");
      return next;
    }, { replace: true });
  }
  /** 在安全缩放范围内更新缩放比例，并在提供锚点时保持光标处位置稳定。 */
  function setZoomSafe(value: number, anchor?: { clientX: number; clientY: number }) {
    const next = Math.min(3, Math.max(0.75, value));
    if (next === 1) {
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      return;
    }
    if (anchor && viewportRef.current) {
      const bounds = viewportRef.current.getBoundingClientRect();
      const localX = anchor.clientX - bounds.left;
      const localY = anchor.clientY - bounds.top;
      const ratio = next / zoom;
      setOffset({
        x: localX - (localX - offset.x) * ratio,
        y: localY - (localY - offset.y) * ratio,
      });
    }
    setZoom(next);
  }
  /** 处理地图创建或重命名弹窗的提交结果。 */
  function handleMapDialogSubmit(name: string, scale: MapScale) {
    if (mapDialogMode === "edit" && activeMap) {
      useMapStore.getState().updateMap(activeMap.id, { name, scale });
    } else {
      const mapId = useMapStore.getState().createMap(name, scale);
      selectMap(mapId);
    }
    setMapDialogMode(null);
  }

  useEffect(() => () => {
    generateAbortRef.current?.abort();
  }, []);

  /** 取消正在后台 Worker 中执行的程序化地图生成任务。 */
  function cancelGenerateMap() {
    generateAbortRef.current?.abort();
  }

  /** 执行程序化地图生成，保存地形底图并注册生成式矢量省份数据。 */
  async function handleGenerateMap(options: {
    target: "replace" | "new";
    mapName: string;
    config: MapGenerationConfig;
  }) {
    generateAbortRef.current?.abort();
    const controller = new AbortController();
    generateAbortRef.current = controller;
    setGenerating(true);
    try {
      const { data, terrainBlob } = await generateProceduralMapInWorker(options.config, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      let targetMapId = activeMap?.id ?? "";
      if (options.target === "new" || !activeMap) {
        targetMapId = useMapStore.getState().createMap(options.mapName, "World", {
          kind: "generated",
          viewStyle: "hybrid",
        });
      } else {
        useMapStore.getState().updateMap(activeMap.id, { name: options.mapName, kind: "generated", viewStyle: "hybrid" });
      }
      const resolvedId = await replaceMapImage(targetMapId, terrainBlob);
      useMapStore.getState().registerGeneratedMap(resolvedId, data, "hybrid");
      selectMap(resolvedId);
      setImageRevision((rev) => rev + 1);
      setSelectedId(null);
      setSelectedProvinceId(data.provinces[0]?.id ?? null);
      setEditMode(true);
      setEditorTool("select");
      setGenerateDialogOpen(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      throw error;
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
      setGenerating(false);
    }
  }

  /** 刷新指定快照的离屏缩略图并同步更新其绑定的时间轴条目预览图。 */
  function refreshSnapshotPreview(snapshotId: string) {
    const latest = useMapStore.getState();
    const snap = latest.snapshots.find((s) => s.id === snapshotId);
    if (!snap) return;
    const generated = latest.generatedMaps[snap.mapId];
    if (!generated) return;
    const mapRecord = latest.maps.find((m) => m.id === snap.mapId);
    const dataUrl = renderSnapshotThumbnailDataUrl(
      generated,
      snap.states,
      snap.provinces,
      baseImageElRef.current,
      mapRecord?.viewStyle ?? "hybrid",
    );
    if (!dataUrl) return;
    latest.updateSnapshot(snapshotId, { previewDataUrl: dataUrl });
    if (snap.timelineItemId) {
      useTimelineStore.getState().updateItem(snap.timelineItemId, {
        previewImageDataUrl: dataUrl,
      });
    }
  }

  /** 在处于历史快照模式编辑时，防抖自动重绘快照预览图以保持时间轴预览最新。 */
  function scheduleSnapshotPreviewSync() {
    const snapshotId = stageInfo.snapshot?.id;
    if (!snapshotId) return;
    window.clearTimeout(previewSyncTimerRef.current);
    previewSyncTimerRef.current = window.setTimeout(() => {
      refreshSnapshotPreview(snapshotId);
    }, 380);
  }

  /** 新建历史快照并绑定或自动创建对应的时间轴条目。 */
  function handleCreateSnapshotAndBind(input: {
    title: string;
    year: number;
    summary: string;
    laneId: string;
    existingTimelineItemId: string;
  }) {
    if (!activeMap || !stageInfo.generated || !stageInfo.bundle) return;
    const previewDataUrl = renderSnapshotThumbnailDataUrl(
      stageInfo.generated,
      stageInfo.bundle.states,
      stageInfo.bundle.provinces,
      baseImageElRef.current,
      activeMap.viewStyle ?? "hybrid",
    );

    const snapshotId = useMapStore.getState().createSnapshot({
      mapId: activeMap.id,
      title: input.title,
      year: input.year,
      summary: input.summary,
      timelineItemId: input.existingTimelineItemId || null,
      previewDataUrl,
    });
    if (!snapshotId) return;

    if (input.existingTimelineItemId) {
      useTimelineStore.getState().updateItem(input.existingTimelineItemId, {
        mapId: activeMap.id,
        mapSnapshotId: snapshotId,
        previewImageDataUrl: previewDataUrl ?? undefined,
      });
      useMapStore.getState().updateSnapshot(snapshotId, { timelineItemId: input.existingTimelineItemId });
    } else {
      const timelineId = useTimelineStore.getState().createItem({
        entryId: null,
        title: input.title,
        startYear: input.year,
        endYear: null,
        description: input.summary,
        color: null,
        category: input.laneId,
        importance: warzoneCount > 0 ? 4 : 3,
        certainty: "canon",
        mapId: activeMap.id,
        mapSnapshotId: snapshotId,
        previewImageDataUrl: previewDataUrl,
      });
      useMapStore.getState().updateSnapshot(snapshotId, { timelineItemId: timelineId });
    }
  }

  /** 响应交互式省份点击或画笔涂刷操作，并记录涂刷前的阶段撤销点。 */
  function handleSelectOrPaintProvince(provinceId: string) {
    if (!activeMap || !stageInfo.bundle) return;
    setSelectedId(null);
    setSelectedProvinceId(provinceId);

    if (!editMode || editorTool === "select") return;
    const prevBundle = cloneStageBundle(stageInfo.bundle);
    const snapshotIdForUndo = stageInfo.snapshot?.id ?? null;
    const provinceLabel =
      stageInfo.bundle.provinces[provinceId]?.name ||
      stageInfo.generated?.provinces.find((p) => p.id === provinceId)?.name ||
      provinceId;

    if (editorTool === "paint-owner") {
      useMapStore.getState().updateStageProvince(
        activeMap.id,
        provinceId,
        { ownerStateId: effectiveBrushStateId || null },
        { autoMarkWarzoneOnOwnerChange },
      );
      useUndoStore.getState().show(provinceLabel, () => {
        useMapStore.getState().replaceStageBundle(activeMap.id, snapshotIdForUndo, prevBundle);
        scheduleSnapshotPreviewSync();
      });
      scheduleSnapshotPreviewSync();
    } else if (editorTool === "paint-warzone") {
      const current = stageInfo.bundle.provinces[provinceId];
      if (!current) return;
      const nextStatus = current.status === "warzone" ? "peace" : "warzone";
      useMapStore.getState().updateStageProvince(activeMap.id, provinceId, {
        status: nextStatus,
        contestedWithStateId: nextStatus === "peace" ? null : current.contestedWithStateId,
      });
      useUndoStore.getState().show(provinceLabel, () => {
        useMapStore.getState().replaceStageBundle(activeMap.id, snapshotIdForUndo, prevBundle);
        scheduleSnapshotPreviewSync();
      });
      scheduleSnapshotPreviewSync();
    }
  }

  /** 切换历史快照并同步年代筛选器至快照年份。 */
  function handleSelectSnapshot(snapshotId: string | null) {
    if (!activeMap) return;
    useMapStore.getState().setActiveSnapshot(activeMap.id, snapshotId);
    if (snapshotId === null) {
      setEraYear("");
    } else {
      const snap = mapSnapshots.find((s) => s.id === snapshotId);
      if (snap) setEraYear(String(snap.year));
    }
  }

  /** 弹出确认后删除指定图层，并将其下的标记回退到备用图层。 */
  async function handleDeleteLayer(layerId: string, layerName: string) {
    if (mapLayers.length <= 1) return;
    const fallback = mapLayers.find((layer) => layer.id !== layerId);
    if (!fallback) return;
    const count = markerCountsByLayer.get(layerId) ?? 0;
    const confirmed = await dialog.confirm({
      message: t("map.deleteLayerConfirm", { name: layerName, count, fallback: fallback.name }),
      danger: true,
      confirmLabel: t("common.delete"),
    });
    if (confirmed) useMapStore.getState().deleteLayer(layerId);
  }
  /** 校验并上传新的地图底图图片，支持中止控制与错误提示。 */
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeMap || imageOperationRef.current) return;
    if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) {
      setImageError(t("map.imageSizeError"));
      return;
    }
    const controller = new AbortController();
    imageOperationRef.current = controller;
    setImageBusy(true);
    try {
      const nextMapId = await replaceMapImage(activeMap.id, file, controller.signal);
      if (controller.signal.aborted) return;
      if (nextMapId !== activeMap.id) selectMap(nextMapId);
      setImageRevision((revision) => revision + 1);
    } catch (error) {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        setImageError(t("map.imageSaveError"));
      }
    } finally {
      if (imageOperationRef.current === controller) imageOperationRef.current = null;
      if (!imageOperationRef.current) setImageBusy(false);
    }
  }
  /** 确认后删除当前激活的地图及其关联底图资源。 */
  async function deleteActiveMap() {
    if (!activeMap || imageOperationRef.current) return;
    const controller = new AbortController();
    imageOperationRef.current = controller;
    setImageBusy(true);
    try {
      if (
        store.maps.length === 1 ||
        !await dialog.confirm({ message: t("map.deleteMapConfirm", { name: activeMap.name }), danger: true, confirmLabel: t("common.delete") })
      ) return;
      if (controller.signal.aborted) return;
      await deleteMapWithImage(activeMap.id, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        setImageError(t("map.deleteError"));
      }
    } finally {
      if (imageOperationRef.current === controller) imageOperationRef.current = null;
      if (!imageOperationRef.current) setImageBusy(false);
    }
  }
  /** 在放置模式下根据点击坐标在地图上创建新标记。 */
  function placeMarker(event: React.MouseEvent<HTMLDivElement>) {
    if (!activeMap || !placing || !viewportRef.current || (!imageUrl && !isGeneratedMap)) return;
    const bounds = viewportRef.current.getBoundingClientRect();
    const x =
      ((event.clientX - bounds.left - offset.x) / zoom / bounds.width) * 100;
    const y =
      ((event.clientY - bounds.top - offset.y) / zoom / bounds.height) * 100;
    if (x < 0 || x > 100 || y < 0 || y > 100) return;
    const id = useMapStore.getState().addMarker({
      mapId: activeMap.id,
      layerId:
        mapLayers[0]?.id ?? useMapStore.getState().addLayer(activeMap.id, t("map.placesLayer")),
      entryIds: [],
      title: t("map.untitledPlace"),
      description: "",
      category: "Settlement",
      x,
      y,
      color: colors[mapMarkers.length % colors.length],
      size: "Medium",
      startYear: null,
      endYear: null,
    });
    setSelectedId(id);
    setSelectedProvinceId(null);
    setPlacing(false);
  }
  /** 记录画布拖拽平移起点并捕获指针事件。 */
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (placing || (!imageUrl && !isGeneratedMap)) return;
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      ox: offset.x,
      oy: offset.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  useEffect(() => {
    /** 监听 Escape 键以退出放置标记或路线绘制模式。 */
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setPlacing(false);
      setRouteDrawing(false);
      setRouteFromId(null);
      setEditorTool("select");
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  /** 选中指定标记并将视口平滑定位居中到该标记。 */
  function focusMarker(marker: (typeof mapMarkers)[number]) {
    setSelectedId(marker.id);
    setSelectedProvinceId(null);
    if (!viewportRef.current) return;
    const bounds = viewportRef.current.getBoundingClientRect();
    const targetZoom = Math.max(zoom, 1.4);
    setZoom(targetZoom);
    setOffset({
      x: bounds.width / 2 - (marker.x / 100) * bounds.width * targetZoom,
      y: bounds.height / 2 - (marker.y / 100) * bounds.height * targetZoom,
    });
  }

  /** 选中指定省份并将视口居中缩放定位到该区块中心。 */
  function focusProvince(provinceId: string) {
    if (!stageInfo.generated) return;
    const geom = stageInfo.generated.provinces.find((p) => p.id === provinceId);
    if (!geom) return;
    setSelectedId(null);
    setSelectedProvinceId(geom.id);
    if (!viewportRef.current) return;
    const bounds = viewportRef.current.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const targetZoom = Math.max(zoom, 1.35);
    const pxRatio = geom.center[0] / stageInfo.generated.width;
    const pyRatio = geom.center[1] / stageInfo.generated.height;
    setZoom(targetZoom);
    setOffset({
      x: bounds.width / 2 - pxRatio * bounds.width * targetZoom,
      y: bounds.height / 2 - pyRatio * bounds.height * targetZoom,
    });
  }

  /** 更新光标在底图上的百分比坐标，并支持在任意缩放倍率下拖拽平移画布。 */
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (viewportRef.current && (imageUrl || isGeneratedMap)) {
      const bounds = viewportRef.current.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) {
        const x = Math.min(100, Math.max(0, ((event.clientX - bounds.left - offset.x) / zoom / bounds.width) * 100));
        const y = Math.min(100, Math.max(0, ((event.clientY - bounds.top - offset.y) / zoom / bounds.height) * 100));
        setCursorPos({ x, y });
      }
    }
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.ox + event.clientX - dragRef.current.x,
      y: dragRef.current.oy + event.clientY - dragRef.current.y,
    });
  }
  /** 响应鼠标滚轮以光标位置为锚点缩放地图。 */
  function wheel(event: WheelEvent<HTMLDivElement>) {
    if (!imageUrl && !isGeneratedMap) return;
    event.preventDefault();
    setZoomSafe(zoom + (event.deltaY < 0 ? 0.15 : -0.15), {
      clientX: event.clientX,
      clientY: event.clientY,
    });
  }
  /** 开始拖拽地图标记并初始化拖拽预览状态。 */
  function startMarkerDrag(event: PointerEvent<HTMLButtonElement>, marker: (typeof mapMarkers)[number]) {
    if (placing) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggingMarker({
      id: marker.id,
      startX: event.clientX,
      startY: event.clientY,
      origX: marker.x,
      origY: marker.y,
      x: marker.x,
      y: marker.y,
      moved: false,
    });
  }
  /** 在超过移动阈值后实时计算并更新拖拽中标记的百分比坐标。 */
  function moveMarkerDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!draggingMarker || !viewportRef.current) return;
    const dx = event.clientX - draggingMarker.startX;
    const dy = event.clientY - draggingMarker.startY;
    const moved = draggingMarker.moved || Math.hypot(dx, dy) >= 4;
    if (!moved) return;
    const bounds = viewportRef.current.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, draggingMarker.origX + (dx / zoom / bounds.width) * 100));
    const y = Math.min(100, Math.max(0, draggingMarker.origY + (dy / zoom / bounds.height) * 100));
    setDraggingMarker({ ...draggingMarker, x, y, moved: true });
  }
  /** 结束标记拖拽，提交新坐标并注册撤销操作。 */
  function endMarkerDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!draggingMarker) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (draggingMarker.moved) {
      const { id, origX, origY, x, y } = draggingMarker;
      useMapStore.getState().updateMarker(id, { x, y });
      const title = markersById.get(id)?.title ?? t("map.untitledPlace");
      useUndoStore.getState().show(title, () => {
        useMapStore.getState().updateMarker(id, { x: origX, y: origY });
      });
    }
    setSelectedId(draggingMarker.id);
    setSelectedProvinceId(null);
    setDraggingMarker(null);
  }

  if (!activeMap) {
    return (
      <MotionPage className="space-y-4">
        <div className="ws-workbench">
          <h1 className="ws-workbench-name">{t("map.worldAtlas")}</h1>
        </div>
        <div className="ws-compact-surface ws-empty-state">
          <p className="text-sm text-[var(--text-muted)]">{t("map.worldAtlas")}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => setGenerateDialogOpen(true)} className="ws-button-primary inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold">
              <Sparkles size={16} />
              {t("map.generateBtn")}
            </button>
            <button type="button" onClick={() => setMapDialogMode("create")} className="ws-button-secondary inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold">
              <Plus size={16} />
              {t("map.newMap")}
            </button>
          </div>
        </div>
        {mapDialogMode ? (
          <CreateMapDialog
            mode="create"
            initialName=""
            initialScale="Region"
            onSubmit={handleMapDialogSubmit}
            onClose={() => setMapDialogMode(null)}
          />
        ) : null}
        {generateDialogOpen ? (
          <GenerateMapDialog
            activeMapName=""
            hasActiveMap={false}
            busy={generating}
            onGenerate={handleGenerateMap}
            onCancel={cancelGenerateMap}
            onClose={() => setGenerateDialogOpen(false)}
          />
        ) : null}
      </MotionPage>
    );
  }

  const hasCanvasContent = Boolean(imageUrl || isGeneratedMap);
  const currentViewStyle: MapViewStyle = activeMap.viewStyle ?? "hybrid";

  return (
    <MotionPage className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        disabled={imageBusy}
        onChange={upload}
        className="hidden"
      />
      <div className="ws-workbench flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="ws-workbench-name truncate">{activeMap.name}</h1>
            <button
              type="button"
              onClick={() => setMapDialogMode("edit")}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
              aria-label={t("map.renameMap")}
              title={t("map.renameMap")}
            >
              <Pencil size={13} />
            </button>
          </div>
          <p className="ws-workbench-meta mt-0.5">
            {t(`map.scale.${activeMap.scale}`)} · {mapMarkers.length}{" "}
            {t("map.markers")} · {mapConnections.length}{" "}
            {t("map.connectionsWord")}
            {isGeneratedMap && stageInfo.generated ? (
              <>
                {" "}· {stageInfo.generated.provinces.length} {t("map.provincesCountWord")}
                {warzoneCount > 0 ? ` · ${t("map.warzonesCountLabel", { count: warzoneCount })}` : ""}
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMobilePanelOpen((open) => !open)}
            aria-expanded={mobilePanelOpen}
            className="ws-button-secondary flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold xl:hidden"
          >
            <Layers size={15} />
            {mobilePanelOpen ? t("map.hideAtlasPanel") : t("map.showAtlasPanel")}
          </button>

          <button
            type="button"
            onClick={() => setGenerateDialogOpen(true)}
            className="ws-button-secondary flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
          >
            <Sparkles size={15} />
            {t("map.generateBtn")}
          </button>

          {isGeneratedMap ? (
            <button
              type="button"
              onClick={() => setEditMode((v) => !v)}
              aria-pressed={editMode}
              className={`ws-button-secondary flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold ${editMode ? "ws-chip-active" : ""}`}
            >
              <Pencil size={15} />
              {editMode ? t("map.editModeOn") : t("map.viewModeOn")}
            </button>
          ) : null}

          <label className="ws-input flex h-11 items-center gap-2 rounded-full px-4 text-sm">
            <span className="text-[var(--text-faint)]">{t("map.era")}</span>
            <input
              type="number"
              value={eraYear}
              onChange={(event) => setEraYear(event.target.value)}
              placeholder={t("map.anyYear")}
              className="w-24 bg-transparent outline-none"
            />
          </label>
          {hasCanvasContent ? (
            <>
              <button
                type="button"
                onClick={() => setShowLabels((value) => !value)}
                aria-pressed={showLabels}
                className={`ws-button-secondary flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold ${showLabels ? "ws-chip-active" : ""}`}
              >
                <Tag size={15} />
                {t("map.showLabels")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRouteDrawing((value) => !value);
                  setRouteFromId(null);
                  setPlacing(false);
                }}
                aria-pressed={routeDrawing}
                className={`ws-button-secondary flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold ${routeDrawing ? "ws-chip-active" : ""}`}
              >
                <Route size={15} />
                {t("map.drawRoute")}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={imageBusy}
                className="ws-button-secondary flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
              >
                <ImageUp size={16} />
                {t("map.replace")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlacing(!placing);
                  setRouteDrawing(false);
                  setRouteFromId(null);
                }}
                className="ws-button-primary flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold"
              >
                {placing ? <X size={16} /> : <MapPin size={16} />}
                {placing ? t("map.cancel") : t("map.placeMarker")}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* 生成式地图编辑工具与视图模式条 */}
      {isGeneratedMap && stageInfo.bundle ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-solid)] px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
              {t("map.viewStyleLabel")}
            </span>
            {VIEW_STYLES.map((styleId) => (
              <button
                key={styleId}
                type="button"
                onClick={() => useMapStore.getState().updateMap(activeMap.id, { viewStyle: styleId })}
                aria-pressed={currentViewStyle === styleId}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                  currentViewStyle === styleId
                    ? "bg-[var(--accent)] text-white"
                    : "bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {t(`map.viewStyle.${styleId}`)}
              </button>
            ))}
          </div>

          {editMode ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditorTool("select")}
                aria-pressed={editorTool === "select"}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  editorTool === "select"
                    ? "bg-[var(--accent-soft)] text-[var(--accent-strong)] ring-1 ring-[var(--accent)]"
                    : "bg-[var(--surface-muted)] text-[var(--text-muted)]"
                }`}
              >
                <Pencil size={12} />
                {t("map.toolSelectAndEdit")}
              </button>
              <button
                type="button"
                onClick={() => setEditorTool("paint-owner")}
                aria-pressed={editorTool === "paint-owner"}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  editorTool === "paint-owner"
                    ? "bg-[var(--accent-soft)] text-[var(--accent-strong)] ring-1 ring-[var(--accent)]"
                    : "bg-[var(--surface-muted)] text-[var(--text-muted)]"
                }`}
              >
                <Paintbrush size={12} />
                {t("map.toolPaintOwner")}
              </button>
              {editorTool === "paint-owner" ? (
                <SelectMenu
                  value={effectiveBrushStateId}
                  onChange={setBrushStateId}
                  ariaLabel={t("map.ownerState")}
                  className="h-7 w-36"
                  buttonClassName="rounded-full px-2.5 text-xs"
                  options={stageInfo.bundle.states.map((s) => ({ value: s.id, label: s.name }))}
                />
              ) : null}
              <button
                type="button"
                onClick={() => setEditorTool("paint-warzone")}
                aria-pressed={editorTool === "paint-warzone"}
                style={editorTool === "paint-warzone" ? { background: "#dc2626", color: "#fff" } : undefined}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  editorTool === "paint-warzone"
                    ? ""
                    : "bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-red-500"
                }`}
              >
                <Swords size={12} />
                {t("map.toolPaintWarzone")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {placing ? (
        <div className="rounded-[1.2rem] border border-[var(--border-strong)] bg-[var(--accent-soft)] px-4 py-3 text-sm">
          {t("map.placeHint")}
        </div>
      ) : null}
      {routeDrawing ? (
        <div className="rounded-[1.2rem] border border-[var(--border-strong)] bg-[var(--accent-soft)] px-4 py-3 text-sm">
          {routeFromId ? t("map.routeEndHint") : t("map.routeStartHint")}
        </div>
      ) : null}
      {imageError ? (
        <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-500">
          {imageError}
        </div>
      ) : null}

      <section className="grid min-h-[640px] gap-4 xl:grid-cols-[19rem_minmax(0,1fr)_20rem]">
        <aside className={`ws-compact-surface min-h-0 flex-col p-4 ${mobilePanelOpen ? "flex" : "hidden xl:flex"}`}>
          <LayoutGroup id="map-sidebar-tabs">
            <div role="tablist" className="grid grid-cols-3 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-1">
              {([
                { id: "maps" as const, label: t("map.maps") },
                { id: "layers" as const, label: t("map.layers") },
                { id: "markers" as const, label: t("map.markersTab") },
              ]).map((tab) => {
                const active = panel === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPanel(tab.id)}
                    className={`relative rounded-full py-2 text-xs font-semibold transition-colors ${active ? "text-[var(--text)]" : "text-[var(--text-muted)]"}`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="map-sidebar-tab"
                        transition={reduceMotion ? { duration: 0 } : swissSpring}
                        className="ws-pill-glide"
                      />
                    ) : null}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
          {panel === "maps" ? (
            <>
              <div className="mt-4 flex items-center justify-between px-1">
                <span className="text-[.68rem] font-bold uppercase tracking-[.18em] text-[var(--text-faint)]">
                  {t("map.worldAtlas")}
                </span>
                <button
                  type="button"
                  onClick={() => setMapDialogMode("create")}
                  className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-muted)]"
                  aria-label={t("map.newMap")}
                  title={t("map.newMap")}
                >
                  <Plus size={15} />
                </button>
              </div>
              <div className="mt-2 space-y-1">
                {store.maps.map((map) => (
                  <button
                    key={map.id}
                    type="button"
                    onClick={() => selectMap(map.id)}
                    className={`flex w-full items-center gap-3 rounded-[1.15rem] border px-4 py-3.5 text-left ${map.id === activeMap.id ? "border-[var(--border-strong)] bg-[var(--accent-soft)]" : "border-transparent hover:bg-[var(--surface-muted)]"}`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-muted)]">
                      {map.kind === "generated" ? <Sparkles size={17} /> : <FileImage size={18} />}
                    </div>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">
                        {map.name}
                      </span>
                      <span className="mt-1 block text-xs text-[var(--text-faint)]">
                        {t(`map.scale.${map.scale}`)} ·{" "}
                        {markerCountsByMap.get(map.id) ?? 0}{" "}
                        {t("map.markers")}
                      </span>
                    </span>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={deleteActiveMap}
                disabled={store.maps.length === 1 || imageBusy}
                className="mt-auto flex items-center gap-2 px-2 pt-4 text-xs font-semibold text-[var(--text-faint)] hover:text-red-500"
              >
                <Trash2 size={14} />
                {t("map.deleteCurrent")}
              </button>
            </>
          ) : panel === "layers" ? (
            <>
              <div className="mt-4 flex items-center justify-between px-1">
                <span className="text-[.68rem] font-bold uppercase tracking-[.18em] text-[var(--text-faint)]">
                  {t("map.visibleLayers")}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const name = await dialog.prompt({ message: t("map.layerName"), confirmLabel: t("common.create") });
                    if (name) useMapStore.getState().addLayer(activeMap.id, name);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-muted)]"
                  aria-label={t("map.layerName")}
                  title={t("map.layerName")}
                >
                  <Plus size={15} />
                </button>
              </div>
              <div className="mt-2 space-y-1.5">
                {mapLayers.map((layer, index) => (
                  <div
                    key={layer.id}
                    className="group flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-[var(--surface-muted)]"
                  >
                    <button
                      type="button"
                      onClick={() => useMapStore.getState().toggleLayer(layer.id)}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-raised)]"
                      aria-label={layer.name}
                    >
                      {layer.visible ? (
                        <Eye size={15} />
                      ) : (
                        <EyeOff size={15} className="text-[var(--text-faint)]" />
                      )}
                    </button>
                    <input
                      type="color"
                      value={layer.color}
                      onChange={(event) => useMapStore.getState().updateLayer(layer.id, { color: event.target.value })}
                      className="h-6 w-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                      aria-label={t("map.layerColor")}
                      title={t("map.layerColor")}
                    />
                    <input
                      value={layer.name}
                      onChange={(event) => useMapStore.getState().updateLayer(layer.id, { name: event.target.value })}
                      aria-label={t("map.renameLayer")}
                      className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-sm font-medium outline-none focus:bg-[var(--surface-solid)] focus:ring-1 focus:ring-[var(--accent)]"
                    />
                    <span className="text-xs tabular-nums text-[var(--text-faint)]">
                      {markerCountsByLayer.get(layer.id) ?? 0}
                    </span>
                    <span className="flex shrink-0">
                      <button type="button" disabled={index === 0} onClick={() => useMapStore.getState().moveLayer(layer.id, -1)} className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-raised)] disabled:opacity-25" aria-label={t("map.moveLayerUp")}><ChevronUp size={13} /></button>
                      <button type="button" disabled={index === mapLayers.length - 1} onClick={() => useMapStore.getState().moveLayer(layer.id, 1)} className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-raised)] disabled:opacity-25" aria-label={t("map.moveLayerDown")}><ChevronDown size={13} /></button>
                      <button
                        type="button"
                        disabled={mapLayers.length <= 1}
                        onClick={() => void handleDeleteLayer(layer.id, layer.name)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-faint)] hover:bg-red-500/10 hover:text-red-500 disabled:opacity-25"
                        aria-label={t("map.deleteLayer")}
                        title={t("map.deleteLayer")}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="mt-4 flex-1 space-y-1.5 overflow-y-auto pr-1 max-h-56">
              {matchedProvinces.length > 0 && stageInfo.bundle ? (
                <div className="mb-2 space-y-1 border-b border-[var(--border)] pb-2">
                  <p className="px-1 text-[10px] font-bold uppercase tracking-[.14em] text-[var(--text-faint)]">
                    {t("map.matchedProvinces")} ({matchedProvinces.length})
                  </p>
                  {matchedProvinces.slice(0, 12).map((geom) => {
                    const st = stageInfo.bundle!.provinces[geom.id];
                    const owner = st?.ownerStateId ? stateById.get(st.ownerStateId) : null;
                    const isWar = st?.status === "warzone" || st?.status === "besieged";
                    return (
                      <button
                        key={`match-${geom.id}`}
                        type="button"
                        onClick={() => focusProvince(geom.id)}
                        className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${selectedProvinceId === geom.id ? "border-[var(--border-strong)] bg-[var(--accent-soft)]" : "border-transparent hover:bg-[var(--surface-muted)]"}`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ background: owner?.color ?? "#94a3b8" }}
                        />
                        <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text)]">
                          {st?.name || geom.name}
                        </span>
                        {isWar ? (
                          <Swords size={12} className="shrink-0 text-red-500" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {visibleMarkers.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-faint)]">{t("map.selectMarker")}</p>
              ) : (
                visibleMarkers.map((marker) => (
                  <button
                    key={marker.id}
                    type="button"
                    onClick={() => focusMarker(marker)}
                    className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition ${selectedId === marker.id ? "border-[var(--border-strong)] bg-[var(--accent-soft)]" : "border-transparent hover:bg-[var(--surface-muted)]"}`}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                      style={{ background: marker.color }}
                    >
                      {categoryGlyph[marker.category]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-[var(--text)]">{marker.title}</span>
                      <span className="block text-[10px] tabular-nums text-[var(--text-faint)]">{Math.round(marker.x)}% · {Math.round(marker.y)}%</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
          <div className="mt-4 border-t border-[var(--border)] pt-4">
            <label className="ws-input flex h-10 items-center gap-2 rounded-full px-3">
              <Search size={15} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("map.search")}
                aria-label={t("map.search")}
                className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              />
            </label>
            {panel !== "markers" && matchedProvinces.length > 0 && stageInfo.bundle ? (
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-1.5">
                <p className="px-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[var(--text-faint)]">
                  {t("map.matchedProvinces")} ({matchedProvinces.length})
                </p>
                {matchedProvinces.slice(0, 8).map((geom) => {
                  const st = stageInfo.bundle!.provinces[geom.id];
                  const owner = st?.ownerStateId ? stateById.get(st.ownerStateId) : null;
                  const isWar = st?.status === "warzone" || st?.status === "besieged";
                  return (
                    <button
                      key={`quick-match-${geom.id}`}
                      type="button"
                      onClick={() => focusProvince(geom.id)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--surface-solid)]"
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: owner?.color ?? "#94a3b8" }}
                      />
                      <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text)]">
                        {st?.name || geom.name}
                      </span>
                      {isWar ? <Swords size={11} className="shrink-0 text-red-500" /> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <SelectMenu
              value={categoryFilter}
              onChange={(value) => setCategoryFilter(value as MarkerCategory | "All")}
              ariaLabel={t("map.category")}
              className="mt-2 h-10 w-full"
              buttonClassName="rounded-full px-3 text-xs"
              options={[{ value: "All", label: t("type.All") }, ...categories.map((category) => ({ value: category, label: t(`map.category.${category}`) }))]}
            />
          </div>
        </aside>

        <div
          ref={viewportRef}
          onClick={placeMarker}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerLeave={() => setCursorPos(null)}
          onWheel={wheel}
          className={`ws-viewport min-h-[560px] bg-[var(--surface-solid)] touch-none ${placing || routeDrawing ? "cursor-crosshair" : hasCanvasContent ? "cursor-grab" : ""}`}
        >
          {!hasCanvasContent ? (
            <div className="ws-empty-state flex h-full min-h-[560px] flex-col items-center justify-center">
              <h3 className="text-base font-semibold">
                {t("map.addArtwork")}
              </h3>
              <p className="mt-2 max-w-md text-center text-xs text-[var(--text-muted)]">
                {t("map.description")}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setGenerateDialogOpen(true);
                  }}
                  className="ws-button-primary flex h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold"
                >
                  <Sparkles size={17} />
                  {t("map.generateBtn")}
                </button>
                <button
                  type="button"
                  disabled={imageBusy}
                  onClick={(event) => {
                    event.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="ws-button-secondary flex h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold"
                >
                  <Upload size={17} />
                  {t("map.uploadImage")}
                </button>
              </div>
            </div>
          ) : (
            <div
              className="absolute inset-0 origin-top-left"
              style={{
                transform: `translate(${offset.x}px,${offset.y}px) scale(${zoom})`,
              }}
            >
              {imageUrl ? (
                <img
                  ref={baseImageElRef}
                  src={imageUrl}
                  alt={activeMap.name}
                  draggable={false}
                  className="h-full w-full select-none object-fill"
                />
              ) : (
                <div className="h-full w-full" style={{ background: "#356491" }} />
              )}

              {isGeneratedMap && stageInfo.generated && stageInfo.bundle && !placing && !routeDrawing ? (
                <InteractiveMapOverlay
                  data={stageInfo.generated}
                  states={stageInfo.bundle.states}
                  provinces={stageInfo.bundle.provinces}
                  wars={stageInfo.bundle.wars}
                  viewStyle={currentViewStyle}
                  showLabels={showLabels}
                  editMode={editMode}
                  activeTool={editorTool}
                  selectedProvinceId={selectedProvinceId}
                  hoveredProvinceId={hoveredProvinceId}
                  highlightedProvinceIds={highlightedProvinceIds}
                  entryTitleById={entryTitleById}
                  onHoverProvince={setHoveredProvinceId}
                  onSelectOrPaintProvince={handleSelectOrPaintProvince}
                  onFocusProvince={focusProvince}
                />
              ) : null}

              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                {visibleConnections.map(({ connection, from: a, to: b }) => {
                    return (
                      <g key={connection.id}>
                        <line
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={connection.color}
                          strokeWidth=".55"
                          strokeDasharray={
                            connection.dashed ? "2 1.5" : undefined
                          }
                          vectorEffect="non-scaling-stroke"
                        />
                        <text
                          x={(a.x + b.x) / 2}
                          y={(a.y + b.y) / 2}
                          fontSize="2.2"
                          textAnchor="middle"
                          fill={connection.color}
                          stroke="white"
                          strokeWidth=".5"
                          paintOrder="stroke"
                        >
                          {connection.label}
                        </text>
                      </g>
                    );
                })}
                {routeDrawing && routeFromId && cursorPos ? (() => {
                  const sourceMarker = markersById.get(routeFromId);
                  if (!sourceMarker) return null;
                  return (
                    <line
                      x1={sourceMarker.x}
                      y1={sourceMarker.y}
                      x2={cursorPos.x}
                      y2={cursorPos.y}
                      stroke="var(--accent)"
                      strokeWidth=".7"
                      strokeDasharray="2 1.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })() : null}
              </svg>
              {visibleMarkers.map((marker) => {
                const liveMarker = markersById.get(marker.id) ?? marker;
                const isDraggingThis = draggingMarker?.id === marker.id && draggingMarker.moved;
                const isRouteSource = routeDrawing && routeFromId === marker.id;
                return (
                <button
                  key={marker.id}
                  type="button"
                  data-click-feedback="none"
                  onPointerDown={(event) => {
                    if (routeDrawing) return;
                    startMarkerDrag(event, marker);
                  }}
                  onPointerMove={moveMarkerDrag}
                  onPointerUp={endMarkerDrag}
                  onPointerCancel={() => setDraggingMarker(null)}
                  onKeyDown={(event) => {
                    const step = event.shiftKey ? 5 : 1;
                    let dx = 0;
                    let dy = 0;
                    if (event.key === "ArrowLeft") dx = -step;
                    else if (event.key === "ArrowRight") dx = step;
                    else if (event.key === "ArrowUp") dy = -step;
                    else if (event.key === "ArrowDown") dy = step;
                    else return;
                    event.preventDefault();
                    const prevX = marker.x;
                    const prevY = marker.y;
                    const nextX = Math.min(100, Math.max(0, prevX + dx));
                    const nextY = Math.min(100, Math.max(0, prevY + dy));
                    useMapStore.getState().updateMarker(marker.id, { x: nextX, y: nextY });
                    useUndoStore.getState().show(marker.title, () => {
                      useMapStore.getState().updateMarker(marker.id, { x: prevX, y: prevY });
                    });
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (isDraggingThis) return;
                    if (routeDrawing) {
                      if (!routeFromId) {
                        setRouteFromId(marker.id);
                      } else if (routeFromId !== marker.id) {
                        useMapStore.getState().addConnection({
                          mapId: activeMap.id,
                          fromMarkerId: routeFromId,
                          toMarkerId: marker.id,
                          type: "Road",
                          label: t("map.connection.Road"),
                          color: marker.color,
                          dashed: false,
                        });
                        setRouteFromId(null);
                        setRouteDrawing(false);
                        setSelectedId(marker.id);
                        setSelectedProvinceId(null);
                      }
                      return;
                    }
                    setSelectedId(marker.id);
                    setSelectedProvinceId(null);
                  }}
                  className={`group absolute -translate-x-1/2 -translate-y-1/2 touch-none ${isDraggingThis ? "z-30 cursor-grabbing scale-110" : routeDrawing ? "cursor-crosshair" : "cursor-grab"}`}
                  style={{ left: `${liveMarker.x}%`, top: `${liveMarker.y}%` }}
                  title={t("map.dragMarkerHint")}
                >
                  <span
                    className={`flex items-center justify-center rounded-full border-2 border-white font-bold text-white shadow-lg ${marker.size === "Small" ? "h-7 w-7 text-xs" : marker.size === "Large" ? "h-12 w-12 text-xl" : "h-9 w-9 text-sm"}`}
                    style={{
                      background: marker.color,
                      outline:
                        isRouteSource || selectedId === marker.id
                          ? `3px solid ${marker.color}66`
                          : undefined,
                    }}
                  >
                    {categoryGlyph[marker.category]}
                  </span>
                  {showLabels ? (
                    <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text)] shadow-sm">
                      {marker.title}
                    </span>
                  ) : (
                    <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-black/75 px-2 py-1 text-[10px] font-semibold text-white opacity-0 group-hover:opacity-100">
                      {marker.title} · {marker.category}
                    </span>
                  )}
                </button>
                );
              })}
            </div>
          )}
          {hasCanvasContent ? (
            <>
              <div className="ws-floating-control absolute bottom-4 right-4 flex overflow-hidden rounded-full">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomSafe(zoom - 0.2);
                  }}
                  className="h-10 w-10"
                  aria-label={t("canvas.zoomOut")}
                  title={t("canvas.zoomOut")}
                >
                  <Minus size={16} className="m-auto" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    resetView();
                  }}
                  className="border-x border-[var(--border)] px-3 text-xs font-semibold"
                  aria-label={`${Math.round(zoom * 100)}%`}
                  title={`${Math.round(zoom * 100)}%`}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomSafe(zoom + 0.2);
                  }}
                  className="h-10 w-10"
                  aria-label={t("canvas.zoomIn")}
                  title={t("canvas.zoomIn")}
                >
                  <Plus size={16} className="m-auto" />
                </button>
              </div>
              <span className="absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-[var(--surface-solid)] px-3 py-1.5 text-xs shadow">
                <span>{imageName || activeMap.name}</span>
                {cursorPos ? (
                  <span className="border-l border-[var(--border)] pl-2 text-[11px] tabular-nums text-[var(--text-faint)]">
                    {t("map.coordinates", { x: Math.round(cursorPos.x), y: Math.round(cursorPos.y) })}
                  </span>
                ) : null}
              </span>
            </>
          ) : null}
        </div>

        {selectedId || !isGeneratedMap || !stageInfo.generated || !stageInfo.bundle ? (
          <MapMarkerPanel
            selectedId={selectedId}
            clearSelection={() => setSelectedId(null)}
          />
        ) : (
          <ProvinceEditorPanel
            mapId={activeMap.id}
            generated={stageInfo.generated}
            states={stageInfo.bundle.states}
            provinces={stageInfo.bundle.provinces}
            wars={stageInfo.bundle.wars}
            selectedProvinceId={selectedProvinceId}
            editMode={editMode}
            activeSnapshotId={stageInfo.snapshot?.id ?? null}
            activeSnapshotYear={stageInfo.snapshot?.year ?? null}
            activeSnapshotTimelineItemId={stageInfo.snapshot?.timelineItemId ?? null}
            autoMarkWarzoneOnOwnerChange={autoMarkWarzoneOnOwnerChange}
            onToggleAutoMarkWarzone={setAutoMarkWarzoneOnOwnerChange}
            onSelectProvince={setSelectedProvinceId}
            onFocusProvince={focusProvince}
            onStageChanged={scheduleSnapshotPreviewSync}
          />
        )}
      </section>

      {isGeneratedMap ? (
        <MapSnapshotBar
          mapId={activeMap.id}
          activeSnapshotId={stageInfo.snapshot?.id ?? null}
          snapshots={mapSnapshots}
          baseProvinces={stageInfo.generated?.baseProvinces}
          hasWarzones={warzoneCount > 0}
          onSelectSnapshot={handleSelectSnapshot}
          onCreateSnapshot={handleCreateSnapshotAndBind}
          onRefreshPreview={refreshSnapshotPreview}
        />
      ) : null}

      {mapDialogMode ? (
        <CreateMapDialog
          mode={mapDialogMode}
          initialName={mapDialogMode === "edit" ? activeMap.name : ""}
          initialScale={mapDialogMode === "edit" ? activeMap.scale : "Region"}
          onSubmit={handleMapDialogSubmit}
          onClose={() => setMapDialogMode(null)}
        />
      ) : null}

      {generateDialogOpen ? (
        <GenerateMapDialog
          activeMapName={activeMap.name}
          hasActiveMap={Boolean(activeMap)}
          busy={generating}
          onGenerate={handleGenerateMap}
          onCancel={cancelGenerateMap}
          onClose={() => setGenerateDialogOpen(false)}
        />
      ) : null}
    </MotionPage>
  );
}
