import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import cytoscape, {
  type Core,
  type LayoutOptions,
  type NodeSingular,
  type StylesheetJson,
} from "cytoscape";
import fcose from "cytoscape-fcose";
import {
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  Focus,
  GitBranch,
  MapPin,
  Maximize2,
  Network,
  Plus,
  RefreshCw,
  Route,
  Search,
  Settings2,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { MotionPage } from "../../shared/components/MotionPage";
import { SelectMenu } from "../../shared/components/SelectMenu";
import { useI18n } from "../../shared/i18n";
import { popoverMotion, sheetPanel, swissSpring } from "../../shared/motion/presets";
import { useTheme, type ResolvedTheme } from "../../shared/theme/ThemeContext";
import { useEntryStore } from "../entries/stores/useEntryStore";
import type { Entry } from "../entries/types";
import {
  ENTRY_TYPES,
  projectGraph,
  TYPE_COLORS,
  type GraphGroup,
} from "./graphModel";
import {
  attachDragPhysics,
  type DragPhysicsController,
  type GraphPhysicsOptions,
} from "./graphPhysics";
import { createGraphSync, type GraphSyncController } from "./graphSync";
import { inverseFor, RELATIONSHIP_TYPES } from "./relationshipMeta";
import {
  useGraphSettingsStore,
  type GraphSettingsStore,
} from "./stores/useGraphSettingsStore";
import { useRelationshipStore } from "./stores/useRelationshipStore";
import type {
  EntryRelationship,
  RelationshipDirection,
  RelationshipStatus,
  RelationshipType,
} from "./types";
import { removeRelationshipWithUndo } from "../../shared/undo/workspaceUndoActions";
import { useMapStore } from "../map/stores/useMapStore";

cytoscape.use(fcose);

/** 根据当前主题生成 Cytoscape 图谱节点与连线的样式表配置。 */
function createGraphStyles(theme: ResolvedTheme): StylesheetJson {
  const dark = theme === "dark";
  const labelColor = dark ? "#eae6dc" : "#1c212b";
  const outlineColor = dark ? "#12151c" : "#f6f4ef";
  const selectedColor = dark ? "#8fb3e8" : "#3b5b8c";
  return [
    {
      selector: "node",
      style: {
        width: "mapData(size, 7, 15, 5, 11)",
        height: "mapData(size, 7, 15, 5, 11)",
        "background-color": "data(color)",
        "border-width": 1,
        "border-color": "data(color)",
        label: "data(label)",
        color: labelColor,
        "font-family": "IBM Plex Sans",
        "font-size": 7.5,
        "font-weight": "normal",
        "text-opacity": (node: NodeSingular) =>
          Number(node.data("labelOpacity") ?? 1),
        "text-valign": "bottom",
        "text-margin-y": 5,
        "text-outline-color": outlineColor,
        "text-outline-width": 2,
        "text-outline-opacity": 0.88,
        "overlay-opacity": 0,
        "transition-property":
          "width, height, opacity, background-color, border-color, border-width, text-opacity, underlay-opacity",
        "transition-duration": 180,
      },
    },
    {
      selector: "node.hovered",
      style: {
        width: 13,
        height: 13,
        "border-width": 2,
        "border-color": selectedColor,
        "underlay-color": "data(color)",
        "underlay-opacity": 0.16,
        "underlay-padding": 7,
        "font-size": 8.5,
        "font-weight": "bold",
        "text-opacity": 1,
        "z-index": 20,
      },
    },
    {
      selector: "node:selected",
      style: {
        width: 14,
        height: 14,
        "border-width": 2.5,
        "border-color": selectedColor,
        "underlay-color": "data(color)",
        "underlay-opacity": 0.2,
        "underlay-padding": 9,
        "font-size": 8.5,
        "font-weight": "bold",
        "text-opacity": 1,
        "z-index": 30,
      },
    },
    {
      selector: "node.focus",
      style: {
        width: 15,
        height: 15,
        "border-width": 2.5,
        "border-color": selectedColor,
      },
    },
    {
      selector: "edge",
      style: {
        width: "mapData(width, 0.7, 3, 0.55, 2)",
        "line-color": "data(color)",
        "target-arrow-color": "data(color)",
        "curve-style": "bezier",
        "target-arrow-shape": "none",
        opacity: 0.26,
        label: "",
        "overlay-opacity": 0,
        "transition-property": "opacity, width",
        "transition-duration": 180,
      },
    },
    {
      selector: "edge.directed",
      style: { "target-arrow-shape": "triangle" },
    },
    { selector: "edge.dashed", style: { "line-style": "dashed" } },
    {
      selector: "edge:selected",
      style: {
        width: 1.8,
        opacity: 0.9,
        label: "data(label)",
        color: labelColor,
        "font-size": 7.5,
        "text-background-color": outlineColor,
        "text-background-opacity": 0.86,
        "text-background-padding": "3px",
      },
    },
    { selector: ".faded", style: { opacity: 0.1 } },
    { selector: ".entering, .exiting", style: { opacity: 0 } },
  ];
}

/** 调整画布视口以完整适配所有节点，并限制最大初始缩放倍率。 */
function fitGraph(graph: Core) {
  graph.resize();
  graph.fit(undefined, 110);
  if (graph.zoom() > 1.08) {
    graph.zoom(1.08);
    graph.center();
  }
}

/** 根据当前缩放级别使用平滑阶梯函数动态更新节点标签透明度。 */
function updateLabelVisibility(graph: Core) {
  // Use rendered scale rather than a manual display control. Smoothstep avoids
  // labels popping abruptly as the user crosses the visibility threshold.
  const lowerZoom = 0.38;
  const upperZoom = 0.78;
  const progress = Math.max(
    0,
    Math.min(1, (graph.zoom() - lowerZoom) / (upperZoom - lowerZoom)),
  );
  const opacity = progress * progress * (3 - 2 * progress);
  graph.nodes().data("labelOpacity", opacity);
}

/** 词条关系图谱主页面组件，集成 Cytoscape 渲染、实时力导向模拟、路径查找与关系编辑面板。 */
export function GraphPage() {
  const { resolvedTheme } = useTheme();
  const { t } = useI18n();
  const entries = useEntryStore((state) => state.entries);
  const openCreateEntry = useEntryStore((state) => state.openCreateEntry);
  const relationships = useRelationshipStore((state) => state.relationships);
  const createRelationship = useRelationshipStore(
    (state) => state.createRelationship,
  );
  const updateRelationship = useRelationshipStore(
    (state) => state.updateRelationship,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Core | null>(null);
  const physicsControllerRef = useRef<DragPhysicsController | null>(null);
  const graphSyncRef = useRef<GraphSyncController | null>(null);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedFocusId = searchParams.get("focus");
  const requestedMode = searchParams.get("mode");
  const requestedYear = searchParams.get("year");
  const validRequestedYear =
    requestedYear !== null && requestedYear.trim() !== "" && Number.isFinite(Number(requestedYear))
      ? requestedYear.trim()
      : "";
  const initialFocusId =
    requestedFocusId && entries.some((entry) => entry.id === requestedFocusId)
      ? requestedFocusId
      : (entries[0]?.id ?? null);
  const [mode, setMode] = useState<"global" | "local">(
    requestedMode === "local" && initialFocusId === requestedFocusId
      ? "local"
      : "global",
  );
  const [focusId, setFocusId] = useState<string | null>(initialFocusId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRelationshipId, setSelectedRelationshipId] = useState<
    string | null
  >(null);
  const [depth, setDepth] = useState(1);
  const [query, setQuery] = useState("");
  const [eraYear, setEraYear] = useState(validRequestedYear);
  const [panelOpen, setPanelOpen] = useState(false);
  const [graphReady, setGraphReady] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [relationType, setRelationType] =
    useState<RelationshipType>("Allied with");
  const [direction, setDirection] = useState<RelationshipDirection>("mutual");
  const [status, setStatus] = useState<RelationshipStatus>("current");
  const reduceMotion = useReducedMotion();
  const [layoutMode, setLayoutMode] = useState<"force" | "concentric" | "circle" | "grid">("force");
  const [quickLinkOpen, setQuickLinkOpen] = useState(false);
  const [quickFromId, setQuickFromId] = useState("");
  const [quickToId, setQuickToId] = useState("");
  const [quickType, setQuickType] = useState<RelationshipType>("Allied with");
  const [pathOpen, setPathOpen] = useState(false);
  const [pathFromId, setPathFromId] = useState("");
  const [pathToId, setPathToId] = useState("");
  const [pathStatus, setPathStatus] = useState<string | null>(null);
  const validEntryIds = useMemo(() => new Set(entries.map((entry) => entry.id)), [entries]);
  const safeQuickFromId = validEntryIds.has(quickFromId) ? quickFromId : "";
  const safeQuickToId = validEntryIds.has(quickToId) && quickToId !== safeQuickFromId ? quickToId : "";
  const safePathFromId = validEntryIds.has(pathFromId) ? pathFromId : "";
  const safePathToId = validEntryIds.has(pathToId) && pathToId !== safePathFromId ? pathToId : "";

  const graphSettings = useGraphSettingsStore(
    useShallow((state) => ({
      visibleTypes: state.visibleTypes,
      showSecrets: state.showSecrets,
      showOrphans: state.showOrphans,
      groups: state.groups,
      nodeRepulsion: state.nodeRepulsion,
      linkDistance: state.linkDistance,
      linkElasticity: state.linkElasticity,
      centerGravity: state.centerGravity,
      animationDuration: state.animationDuration,
    })),
  );
  const {
    visibleTypes,
    showSecrets,
    showOrphans,
    groups,
    nodeRepulsion,
    linkDistance,
    linkElasticity,
    centerGravity,
    animationDuration,
  } = graphSettings;
  const graphSettingsProp = useMemo<GraphSettingsStore>(() => {
    const actions = useGraphSettingsStore.getState();
    return {
      ...graphSettings,
      patch: actions.patch,
      reset: actions.reset,
      toggleType: actions.toggleType,
      addGroup: actions.addGroup,
      updateGroup: actions.updateGroup,
      removeGroup: actions.removeGroup,
    };
  }, [graphSettings]);
  const nodePositionsRef = useRef(useGraphSettingsStore.getState().nodePositions ?? {});
  const physicsOptionsRef = useRef<GraphPhysicsOptions>({
    centerForce: centerGravity,
    repelForce: nodeRepulsion,
    linkForce: linkElasticity,
    linkDistance,
  });
  const themeRef = useRef(resolvedTheme);
  const animationDurationRef = useRef(animationDuration);

  useEffect(() => {
    animationDurationRef.current = animationDuration;
  }, [animationDuration]);

  useEffect(() => {
    nodePositionsRef.current = useGraphSettingsStore.getState().nodePositions ?? {};
    return useGraphSettingsStore.subscribe((state) => {
      nodePositionsRef.current = state.nodePositions ?? {};
    });
  }, []);

  useEffect(() => {
    if (!validRequestedYear) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setEraYear(validRequestedYear);
    });
    return () => {
      cancelled = true;
    };
  }, [validRequestedYear]);

  const year = eraYear === "" ? null : Number(eraYear);
  const projection = useMemo(
    () =>
      projectGraph(entries, relationships, {
        mode,
        focusId,
        depth,
        query,
        visibleTypes,
        showSecrets,
        showOrphans,
        year,
        groups,
      }),
    [
      entries,
      relationships,
      mode,
      focusId,
      depth,
      query,
      visibleTypes,
      showSecrets,
      showOrphans,
      year,
      groups,
    ],
  );
  const visibleEntries = projection.entries;
  const visibleRelationships = projection.relationships;
  const projectionRef = useRef(projection);
  const modeRef = useRef(mode);
  const selected = entries.find((entry) => entry.id === selectedId) ?? null;
  const selectedRelationship =
    relationships.find(
      (relationship) => relationship.id === selectedRelationshipId,
    ) ?? null;
  const selectedRelations = selected
    ? relationships.filter(
        (relationship) =>
          relationship.sourceEntryId === selected.id ||
          relationship.targetEntryId === selected.id,
      )
    : [];

  /** 删除指定关系记录并注册可撤销提示。 */
  function handleDeleteRelationship(id: string) {
    const relationship = relationships.find((item) => item.id === id);
    if (!relationship) return;
    const source = entries.find((entry) => entry.id === relationship.sourceEntryId)?.title;
    const target = entries.find((entry) => entry.id === relationship.targetEntryId)?.title;
    removeRelationshipWithUndo(id, [source, target].filter(Boolean).join(" — ") || t("graph.relationship"));
  }

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const initialProjection = projectionRef.current;
    const initialMode = modeRef.current;
    const graph = cytoscape({
      container,
      elements: initialProjection.elements,
      style: createGraphStyles(themeRef.current),
      layout: { name: "grid", padding: 80 },
      minZoom: 0.08,
      maxZoom: 5,
      boxSelectionEnabled: true,
      textureOnViewport: initialProjection.entries.length > 800,
      hideEdgesOnViewport: initialProjection.entries.length > 1500,
      motionBlur: initialProjection.entries.length < 1000,
    });
    graph.on("mouseover", "node", (event) => {
      event.target.addClass("hovered");
      if (!graph.$(":selected").length) {
        graph.elements().addClass("faded");
        event.target.closedNeighborhood().removeClass("faded");
      }
    });
    graph.on("mouseout", "node", (event) => {
      event.target.removeClass("hovered");
      if (!graph.$(":selected").length) graph.elements().removeClass("faded");
    });
    graph.on("zoom", () => updateLabelVisibility(graph));
    graph.on("dragfree", "node", (event) => {
      const node = event.target;
      const position = node.position();
      const settings = useGraphSettingsStore.getState();
      settings.patch({
        nodePositions: {
          ...(settings.nodePositions ?? {}),
          [node.id()]: { x: position.x, y: position.y },
        },
      });
    });
    graph.on("tap", "node", (event) => {
      const node = event.target;
      graph.elements().addClass("faded");
      node.closedNeighborhood().removeClass("faded");
      setSelectedId(node.id());
      setSelectedRelationshipId(null);
    });
    graph.on("tap", "edge", (event) => {
      graph.elements().removeClass("faded");
      setSelectedRelationshipId(event.target.id());
      setSelectedId(null);
    });
    graph.on("tap", (event) => {
      if (event.target === graph) {
        graph.elements().removeClass("faded");
        setSelectedId(null);
        setSelectedRelationshipId(null);
      }
    });
    graphRef.current = graph;
    const graphSync = createGraphSync(graph, () =>
      physicsControllerRef.current?.wake(),
    );
    graphSyncRef.current = graphSync;
    let physicsController: DragPhysicsController | null = null;
    let revealFrame = 0;
    let revealTimer = 0;
    const frame = window.requestAnimationFrame(() => {
      graph.resize();
      const initialLayout = graph.layout(
        (initialMode === "local"
          ? { name: "concentric", animate: false, padding: 100 }
          : {
              name: "fcose",
              quality:
                initialProjection.entries.length > 1200 ? "draft" : "default",
              randomize: true,
              animate: false,
              fit: true,
              padding: 100,
              nodeRepulsion: () => physicsOptionsRef.current.repelForce,
              idealEdgeLength: () => physicsOptionsRef.current.linkDistance,
              edgeElasticity: () => physicsOptionsRef.current.linkForce,
              gravity: physicsOptionsRef.current.centerForce,
              numIter: initialProjection.entries.length > 1200 ? 1000 : 2500,
              tile: true,
              tilingPaddingVertical: 22,
              tilingPaddingHorizontal: 22,
            }) as unknown as LayoutOptions,
      );
      revealTimer = window.setTimeout(() => setGraphReady(true), 1200);
      graph.one("layoutstop", () => {
        if (graph.destroyed()) return;
        graph.nodes().forEach((node) => {
          const saved = nodePositionsRef.current[node.id()];
          if (saved) node.position(saved);
        });
        fitGraph(graph);
        updateLabelVisibility(graph);
        physicsController = attachDragPhysics(
          graph,
          () => physicsOptionsRef.current,
        );
        physicsControllerRef.current = physicsController;
        window.clearTimeout(revealTimer);
        revealFrame = window.requestAnimationFrame(() => setGraphReady(true));
      });
      initialLayout.run();
    });
    const observer = new ResizeObserver(() => graph.resize());
    observer.observe(container);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(revealTimer);
      window.cancelAnimationFrame(revealFrame);
      physicsController?.destroy();
      if (physicsControllerRef.current === physicsController) {
        physicsControllerRef.current = null;
      }
      graphSync.destroy();
      if (graphSyncRef.current === graphSync) graphSyncRef.current = null;
      observer.disconnect();
      graph.destroy();
      graphRef.current = null;
    };
  }, []);

  useEffect(() => {
    graphSyncRef.current?.sync(projection.elements);
  }, [projection]);

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    graph.style(createGraphStyles(resolvedTheme));
    updateLabelVisibility(graph);
  }, [resolvedTheme]);

  useEffect(() => {
    // Force changes update the running simulation in place. No renderer, graph,
    // layout, or node position is recreated here.
    physicsOptionsRef.current = {
      centerForce: centerGravity,
      repelForce: nodeRepulsion,
      linkForce: linkElasticity,
      linkDistance,
    };
    physicsControllerRef.current?.wake();
  }, [nodeRepulsion, linkDistance, linkElasticity, centerGravity]);

  /** 为当前选中节点创建一条指向目标词条的新关系。 */
  function addRelationship() {
    if (!selected || !targetId || selected.id === targetId) return;
    createRelationship({
      sourceEntryId: selected.id,
      targetEntryId: targetId,
      type: relationType,
      inverseLabel: inverseFor(relationType),
      direction,
      strength: null,
      status,
      startYear: year,
      endYear: null,
      description: "",
      tags: [],
    });
    setTargetId("");
  }
  /** 切换并执行指定的图谱布局算法。 */
  function runLayout(targetLayout = layoutMode) {
    setLayoutMode(targetLayout);
    const graph = graphRef.current;
    if (!graph) return;
    if (targetLayout === "circle" || targetLayout === "grid" || targetLayout === "concentric") {
      graph
        .layout({
          name: targetLayout,
          animate: !reduceMotion,
          animationDuration: reduceMotion ? 0 : Math.min(700, Math.max(220, animationDuration)),
          animationEasing: "ease-out-cubic",
          padding: 90,
          fit: true,
        } as unknown as LayoutOptions)
        .run();
      return;
    }
    graph
      .layout(
        (mode === "local"
          ? {
              name: "concentric",
              animate: !reduceMotion,
              animationDuration: reduceMotion ? 0 : Math.min(900, Math.max(240, animationDuration)),
              animationEasing: "ease-out-cubic",
              padding: 100,
              fit: false,
            }
          : {
              name: "fcose",
              quality: visibleEntries.length > 1200 ? "draft" : "default",
              randomize: false,
              animate: !reduceMotion,
              animationDuration: reduceMotion ? 0 : Math.min(900, Math.max(240, animationDuration)),
              animationEasing: "ease-out-cubic",
              fit: false,
              padding: 100,
              nodeRepulsion: () => nodeRepulsion,
              idealEdgeLength: () => linkDistance,
              edgeElasticity: () => linkElasticity,
              gravity: centerGravity,
              numIter: 1800,
              tile: true,
            }) as unknown as LayoutOptions,
      )
      .run();
  }
  /** 按当前选定的布局模式重新整理图谱节点排布。 */
  function arrange() {
    runLayout(layoutMode);
  }
  /** 通过快捷连线弹层在两个选定词条间创建双向关系。 */
  function handleQuickLink() {
    if (!safeQuickFromId || !safeQuickToId || safeQuickFromId === safeQuickToId) return;
    createRelationship({
      sourceEntryId: safeQuickFromId,
      targetEntryId: safeQuickToId,
      type: quickType,
      inverseLabel: inverseFor(quickType),
      direction: "mutual",
      strength: null,
      status: "current",
      startYear: null,
      endYear: null,
      description: "",
      tags: [],
    });
    setQuickToId("");
    setQuickLinkOpen(false);
  }
  /** 使用 Dijkstra 算法查找并高亮两个节点间的无向最短路径。 */
  function findShortestPath() {
    const graph = graphRef.current;
    if (!graph || !safePathFromId || !safePathToId) return;
    const sourceNode = graph.getElementById(safePathFromId);
    const targetNode = graph.getElementById(safePathToId);
    if (sourceNode.empty() || targetNode.empty()) {
      setPathStatus(t("graph.pathNone"));
      return;
    }
    const dijkstra = graph.elements().dijkstra({ root: sourceNode, directed: false });
    const distance = dijkstra.distanceTo(targetNode);
    if (!Number.isFinite(distance)) {
      graph.elements().removeClass("faded");
      setPathStatus(t("graph.pathNone"));
      return;
    }
    const path = dijkstra.pathTo(targetNode);
    graph.elements().addClass("faded");
    path.removeClass("faded");
    setPathStatus(t("graph.pathSteps", { steps: path.edges().length }));
  }
  /** 清除最短路径高亮状态并恢复全部图谱元素显示。 */
  function clearShortestPath() {
    graphRef.current?.elements().removeClass("faded");
    setPathStatus(null);
  }
  /** 将当前完整图谱画布导出为 2 倍分辨率 PNG 图片并触发下载。 */
  function exportGraphPng() {
    const graph = graphRef.current;
    if (!graph) return;
    const dataUrl = graph.png({
      full: true,
      scale: 2,
      bg: resolvedTheme === "dark" ? "#12151c" : "#f6f4ef",
    });
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = "world-graph.png";
    link.click();
  }
  /** 在滑块拖动期间实时预览物理参数变化并唤醒模拟循环。 */
  function previewPhysics(patch: Partial<GraphPhysicsOptions>) {
    physicsOptionsRef.current = { ...physicsOptionsRef.current, ...patch };
    physicsControllerRef.current?.wake();
  }
  /** 在滑块拖动期间实时更新动画持续时间引用值。 */
  function previewAnimationDuration(value: number) {
    animationDurationRef.current = value;
  }
  /** 处理图谱容器的键盘缩放（`+`/`-`）与方向键平移操作。 */
  function handleGraphKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const graph = graphRef.current;
    if (!graph) return;
    if (event.key === "+" || event.key === "=")
      graph.zoom({
        level: graph.zoom() * 1.2,
        renderedPosition: { x: graph.width() / 2, y: graph.height() / 2 },
      });
    else if (event.key === "-")
      graph.zoom({
        level: graph.zoom() * 0.8,
        renderedPosition: { x: graph.width() / 2, y: graph.height() / 2 },
      });
    else if (
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      const distance = event.shiftKey ? 80 : 25;
      const x =
        event.key === "ArrowLeft"
          ? distance
          : event.key === "ArrowRight"
            ? -distance
            : 0;
      const y =
        event.key === "ArrowUp"
          ? distance
          : event.key === "ArrowDown"
            ? -distance
            : 0;
      graph.panBy({ x, y });
    } else return;
    event.preventDefault();
  }

  return (
    <MotionPage className="space-y-3">
      <h1 className="sr-only">{t("nav.graph")}</h1>
      <div className="ws-workbench">
        <div className="flex items-center gap-2 ws-workbench-meta">
          <span>{visibleEntries.length} {t("graph.notes")}</span>
          <span>·</span>
          <span>{visibleRelationships.length} {t("graph.links")}</span>
        </div>
      </div>
      <details className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] lg:hidden">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{t("graph.accessibleList", { count: visibleEntries.length })}</summary>
        <div className="max-h-56 divide-y divide-[var(--border)] overflow-y-auto border-t border-[var(--border)]">
          {visibleEntries.map((entry) => <button key={entry.id} type="button" onClick={() => { setSelectedId(entry.id); setSelectedRelationshipId(null); }} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-[var(--surface-raised)]"><span className="min-w-0 truncate font-semibold">{entry.title}</span><span className="shrink-0 text-xs text-[var(--text-faint)]">{t(`type.${entry.type}`)}</span></button>)}
        </div>
      </details>
      <section className="ws-viewport h-[72dvh] min-h-[30rem] lg:h-[calc(100vh-8.5rem)] lg:min-h-[620px]">
        <div
          className="pointer-events-none absolute inset-0 opacity-35"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, var(--border-strong) 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />
        <div
          ref={containerRef}
          tabIndex={0}
          onKeyDown={handleGraphKeyDown}
          aria-label={t("graph.aria")}
          className={`absolute inset-0 h-full w-full outline-none transition-opacity duration-500 ${graphReady ? "opacity-100" : "opacity-0"}`}
        />

        {!graphReady ? (
          <div className="graph-loading-layer absolute inset-0 z-10 flex items-center justify-center" role="status" aria-live="polite">
            <div className="text-center">
              <div className="graph-loading-constellation mx-auto" aria-hidden="true">
                <span /><span /><span /><span /><span />
              </div>
              <p className="mt-5 text-xs font-semibold uppercase tracking-[.2em] text-[var(--text-faint)]">{t("graph.preparing")}</p>
            </div>
          </div>
        ) : entries.length === 0 ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
            <div className="ws-compact-surface max-w-md p-6 text-center">
              <Network size={28} strokeWidth={1.5} className="mx-auto text-[var(--accent)]" aria-hidden="true" />
              <h3 className="ws-display mt-3 text-2xl font-semibold text-[var(--text)]">{t("graph.emptyTitle")}</h3>
              <p className="mt-2 text-xs leading-6 text-[var(--text-muted)]">{t("graph.emptyDescription")}</p>
              <button
                type="button"
                onClick={openCreateEntry}
                className="ws-button-primary mt-5 inline-flex h-10 items-center gap-2 rounded-full px-5 text-xs font-semibold"
              >
                <Plus size={14} />
                {t("common.createEntry")}
              </button>
            </div>
          </div>
        ) : null}

        <div className="absolute left-3 right-3 top-3 z-20 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPanelOpen(!panelOpen);
              setQuickLinkOpen(false);
              setPathOpen(false);
            }}
            className="ws-floating-control flex h-9 w-9 items-center justify-center"
            aria-label={t("graph.toggleControls")}
            title={t("graph.toggleControls")}
            aria-expanded={panelOpen}
          >
            <Settings2 size={16} />
          </button>
          <label className="ws-floating-control flex h-9 min-w-0 flex-1 items-center gap-2 px-3 sm:max-w-56">
            <Search size={14} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("graph.search")}
              aria-label={t("graph.search")}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-[var(--text-faint)]"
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
          {entries.length >= 2 ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setQuickLinkOpen((open) => !open);
                  setPathOpen(false);
                  setPanelOpen(false);
                }}
                aria-expanded={quickLinkOpen}
                aria-label={t("graph.quickLink")}
                title={t("graph.quickLink")}
                className={`ws-floating-control flex h-9 items-center gap-1.5 px-3 text-xs font-semibold ${quickLinkOpen ? "ws-chip-active" : ""}`}
              >
                <Plus size={14} />
                <span className="hidden sm:inline">{t("graph.quickLink")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPathOpen((open) => !open);
                  setQuickLinkOpen(false);
                  setPanelOpen(false);
                }}
                aria-expanded={pathOpen}
                aria-label={t("graph.pathFinder")}
                title={t("graph.pathFinder")}
                className={`ws-floating-control flex h-9 items-center gap-1.5 px-3 text-xs font-semibold ${pathOpen ? "ws-chip-active" : ""}`}
              >
                <Route size={14} />
                <span className="hidden sm:inline">{t("graph.pathFinder")}</span>
              </button>
              <button
                type="button"
                onClick={exportGraphPng}
                aria-label={t("graph.exportPng")}
                title={t("graph.exportPng")}
                className="ws-floating-control flex h-9 items-center gap-1.5 px-3 text-xs font-semibold"
              >
                <Download size={14} />
                <span className="hidden md:inline">{t("graph.exportPng")}</span>
              </button>
            </>
          ) : null}
        </div>

        <AnimatePresence>
          {quickLinkOpen ? (
            <motion.div
              key="graph-quick-link"
              initial={reduceMotion ? false : popoverMotion.initial}
              animate={popoverMotion.animate}
              exit={reduceMotion ? undefined : popoverMotion.exit}
              transition={reduceMotion ? { duration: 0 } : popoverMotion.transition}
              className="ws-dropdown-surface absolute left-3 top-14 z-30 w-80 space-y-2.5 p-3 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">{t("graph.quickLink")}</span>
                <button type="button" onClick={() => setQuickLinkOpen(false)} aria-label={t("common.close")} className="rounded p-1 hover:bg-[var(--surface-muted)]"><X size={13} /></button>
              </div>
              <SelectMenu
                value={safeQuickFromId}
                onChange={setQuickFromId}
                ariaLabel={t("graph.pathFrom")}
                className="h-9 w-full"
                buttonClassName="px-2 text-xs"
                options={[{ value: "", label: t("graph.pathFrom") }, ...entries.map((entry) => ({ value: entry.id, label: entry.title }))]}
              />
              <SelectMenu
                value={safeQuickToId}
                onChange={setQuickToId}
                ariaLabel={t("graph.pathTo")}
                className="h-9 w-full"
                buttonClassName="px-2 text-xs"
                options={[{ value: "", label: t("graph.pathTo") }, ...entries.filter((entry) => entry.id !== safeQuickFromId).map((entry) => ({ value: entry.id, label: entry.title }))]}
              />
              <SelectMenu
                value={quickType}
                onChange={(value) => setQuickType(value as RelationshipType)}
                ariaLabel={t("graph.relationship")}
                className="h-9 w-full"
                buttonClassName="px-2 text-xs"
                options={RELATIONSHIP_TYPES.map((type) => ({ value: type, label: t(`relation.${type}`) }))}
              />
              <button
                type="button"
                disabled={!safeQuickFromId || !safeQuickToId || safeQuickFromId === safeQuickToId}
                onClick={handleQuickLink}
                className="ws-button-primary h-9 w-full rounded-lg text-xs font-semibold disabled:opacity-40"
              >
                {t("graph.addLink")}
              </button>
            </motion.div>
          ) : null}
          {pathOpen ? (
            <motion.div
              key="graph-path-finder"
              initial={reduceMotion ? false : popoverMotion.initial}
              animate={popoverMotion.animate}
              exit={reduceMotion ? undefined : popoverMotion.exit}
              transition={reduceMotion ? { duration: 0 } : popoverMotion.transition}
              className="ws-dropdown-surface absolute left-3 top-14 z-30 w-80 space-y-2.5 p-3 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">{t("graph.pathFinder")}</span>
                <button type="button" onClick={() => setPathOpen(false)} aria-label={t("common.close")} className="rounded p-1 hover:bg-[var(--surface-muted)]"><X size={13} /></button>
              </div>
              <SelectMenu
                value={safePathFromId}
                onChange={setPathFromId}
                ariaLabel={t("graph.pathFrom")}
                className="h-9 w-full"
                buttonClassName="px-2 text-xs"
                options={[{ value: "", label: t("graph.pathFrom") }, ...entries.map((entry) => ({ value: entry.id, label: entry.title }))]}
              />
              <SelectMenu
                value={safePathToId}
                onChange={setPathToId}
                ariaLabel={t("graph.pathTo")}
                className="h-9 w-full"
                buttonClassName="px-2 text-xs"
                options={[{ value: "", label: t("graph.pathTo") }, ...entries.filter((entry) => entry.id !== safePathFromId).map((entry) => ({ value: entry.id, label: entry.title }))]}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!safePathFromId || !safePathToId || safePathFromId === safePathToId}
                  onClick={findShortestPath}
                  className="ws-button-primary h-9 flex-1 rounded-lg text-xs font-semibold disabled:opacity-40"
                >
                  {t("graph.pathFinder")}
                </button>
                {pathStatus ? (
                  <button type="button" onClick={clearShortestPath} className="ws-button-secondary h-9 rounded-lg px-3 text-xs">
                    {t("common.close")}
                  </button>
                ) : null}
              </div>
              {pathStatus ? <p className="text-xs font-medium text-[var(--accent)]">{pathStatus}</p> : null}
            </motion.div>
          ) : null}
        </AnimatePresence>

        {panelOpen ? (
          <GraphControls
            mode={mode}
            setMode={setMode}
            focusId={focusId}
            setFocusId={setFocusId}
            entries={entries}
            depth={depth}
            setDepth={setDepth}
            eraYear={eraYear}
            setEraYear={setEraYear}
            settings={graphSettingsProp}
            layoutMode={layoutMode}
            setLayoutMode={runLayout}
            previewPhysics={previewPhysics}
            previewAnimationDuration={previewAnimationDuration}
          />
        ) : null}

        {selected ? (
          <motion.div
            key="graph-node-panel"
            initial={reduceMotion ? false : sheetPanel.initial}
            animate={sheetPanel.animate}
            transition={reduceMotion ? { duration: 0 } : sheetPanel.transition}
            className="ws-sheet-overlay z-20"
          >
            <NodePanel
              entry={selected}
              relationships={selectedRelations}
              entries={entries}
              targetId={targetId}
              setTargetId={setTargetId}
              relationType={relationType}
              setRelationType={setRelationType}
              direction={direction}
              setDirection={setDirection}
              status={status}
              setStatus={setStatus}
              addRelationship={addRelationship}
              deleteRelationship={handleDeleteRelationship}
              close={() => {
                setSelectedId(null);
                graphRef.current?.elements().removeClass("faded");
              }}
              focus={() => {
                setFocusId(selected.id);
                setMode("local");
              }}
              open={() => navigate(`/entries/${selected.id}`)}
              openMap={(url) => navigate(url)}
            />
          </motion.div>
        ) : selectedRelationship ? (
          <motion.div
            key="graph-relationship-panel"
            initial={reduceMotion ? false : sheetPanel.initial}
            animate={sheetPanel.animate}
            transition={reduceMotion ? { duration: 0 } : sheetPanel.transition}
            className="ws-sheet-overlay z-20"
          >
            <RelationshipPanel
              relationship={selectedRelationship}
              entries={entries}
              update={(patch) => updateRelationship(selectedRelationship.id, patch)}
              close={() => setSelectedRelationshipId(null)}
              openMap={(url) => navigate(url)}
              remove={() => {
                handleDeleteRelationship(selectedRelationship.id);
                setSelectedRelationshipId(null);
              }}
            />
          </motion.div>
        ) : null}

        <div className="ws-floating-control absolute bottom-3 left-1/2 z-20 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center overflow-hidden whitespace-nowrap">
          <button
            type="button"
            onClick={() => {
              if (graphRef.current) fitGraph(graphRef.current);
            }}
            className="flex h-9 shrink-0 items-center gap-2 px-3 text-xs hover:bg-[var(--surface-muted)]"
          >
            <Maximize2 size={14} />
            {t("graph.fit")}
          </button>
          <button
            type="button"
            onClick={arrange}
            className="flex h-9 shrink-0 items-center gap-2 border-l border-[var(--border)] px-3 text-xs hover:bg-[var(--surface-muted)]"
          >
            <RefreshCw size={14} />
            {t("graph.stabilize")}
          </button>
          <LayoutGroup id="graph-layout-mode">
            <div className="hidden items-center gap-0.5 border-l border-[var(--border)] px-1 sm:flex">
              {([
                { id: "force" as const, label: t("graph.layoutForce") },
                { id: "concentric" as const, label: t("graph.layoutConcentric") },
                { id: "circle" as const, label: t("graph.layoutCircle") },
                { id: "grid" as const, label: t("graph.layoutGrid") },
              ]).map((item) => {
                const active = layoutMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => runLayout(item.id)}
                    aria-pressed={active}
                    className={`relative h-7 rounded-md px-2 text-[11px] font-semibold transition-colors ${active ? "text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="graph-layout-pill"
                        transition={reduceMotion ? { duration: 0 } : swissSpring}
                        className="ws-pill-glide rounded-md"
                      />
                    ) : null}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>
      </section>
    </MotionPage>
  );
}

type ControlsProps = {
  mode: "global" | "local";
  setMode: (mode: "global" | "local") => void;
  focusId: string | null;
  setFocusId: (id: string) => void;
  entries: Entry[];
  depth: number;
  setDepth: (value: number) => void;
  eraYear: string;
  setEraYear: (value: string) => void;
  settings: GraphSettingsStore;
  layoutMode: "force" | "concentric" | "circle" | "grid";
  setLayoutMode: (layout: "force" | "concentric" | "circle" | "grid") => void;
  previewPhysics: (patch: Partial<GraphPhysicsOptions>) => void;
  previewAnimationDuration: (value: number) => void;
};
/** 图谱设置浮层控制面板，包含过滤条件、节点分组及力导向物理参数调节。 */
function GraphControls(props: ControlsProps) {
  const settings = props.settings;
  const { t } = useI18n();
  return (
    <aside className="ws-popover-enter absolute left-3 top-14 z-20 max-h-[calc(100%-4.5rem)] w-[min(18rem,calc(100%-1.5rem))] overflow-y-auto rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface-solid)_96%,transparent)] text-[var(--text)] shadow-2xl backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <span className="text-xs font-semibold">{t("graph.settings")}</span>
        <button
          type="button"
          onClick={settings.reset}
          className="text-[10px] text-[var(--text-faint)] hover:text-[var(--text)]"
        >
          {t("graph.restore")}
        </button>
      </div>
      <details open className="border-b border-[var(--border)]">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-semibold">
          <ChevronDown size={13} />
          {t("graph.filters")}
        </summary>
        <div className="space-y-4 px-4 pb-5">
          <div className="grid grid-cols-2 rounded-lg bg-[var(--surface-muted)] p-1">
            <button
              type="button"
              onClick={() => props.setMode("global")}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs ${props.mode === "global" ? "bg-[var(--surface-raised)] text-[var(--text)] shadow" : "text-[var(--text-faint)]"}`}
            >
              <Network size={13} />
              {t("graph.global")}
            </button>
            <button
              type="button"
              onClick={() => props.setMode("local")}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs ${props.mode === "local" ? "bg-[var(--surface-raised)] text-[var(--text)] shadow" : "text-[var(--text-faint)]"}`}
            >
              <Focus size={13} />
              {t("graph.local")}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-muted)] p-1 sm:hidden">
            {([
              { id: "force" as const, label: t("graph.layoutForce") },
              { id: "concentric" as const, label: t("graph.layoutConcentric") },
              { id: "circle" as const, label: t("graph.layoutCircle") },
              { id: "grid" as const, label: t("graph.layoutGrid") },
            ]).map((item) => {
              const active = props.layoutMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => props.setLayoutMode(item.id)}
                  aria-pressed={active}
                  className={`rounded-md py-1.5 text-xs ${active ? "bg-[var(--surface-raised)] font-semibold text-[var(--text)] shadow" : "text-[var(--text-faint)]"}`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          {props.mode === "local" ? (
            <>
              <SelectMenu
                value={props.focusId ?? ""}
                onChange={props.setFocusId}
                ariaLabel={t("graph.local")}
                className="h-10 w-full"
                buttonClassName="text-xs"
                options={props.entries.map((entry) => ({ value: entry.id, label: entry.title }))}
              />
              <Range
                label={t("graph.depth")}
                value={props.depth}
                min={1}
                max={3}
                setValue={props.setDepth}
              />
            </>
          ) : null}
          <label className="block">
            <span className="mb-1 block text-[10px] text-[var(--text-faint)]">
              {t("graph.historicalYear")}
            </span>
            <input
              type="number"
              value={props.eraYear}
              onChange={(event) => props.setEraYear(event.target.value)}
              placeholder={t("graph.anyEra")}
              className="ws-input ws-field w-full text-xs outline-none"
            />
          </label>
          <Toggle
            label={t("graph.orphans")}
            value={settings.showOrphans}
            setValue={(showOrphans) => settings.patch({ showOrphans })}
          />
          <Toggle
            label={t("graph.authorSecrets")}
            value={settings.showSecrets}
            setValue={(showSecrets) => settings.patch({ showSecrets })}
          />
          <div className="space-y-1 pt-1">
            {ENTRY_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => settings.toggleType(type)}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-xs hover:bg-[var(--surface-muted)]"
              >
                {settings.visibleTypes.includes(type) ? (
                  <Eye size={13} />
                ) : (
                  <EyeOff size={13} className="text-[var(--text-faint)]" />
                )}
                <span>{t(`type.${type}`)}</span>
              </button>
            ))}
          </div>
        </div>
      </details>
      <details className="border-b border-[var(--border)]">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-semibold">
          <ChevronDown size={13} />
          {t("graph.groups")}
        </summary>
        <div className="space-y-3 px-4 pb-4">
          {settings.groups.map((group) => (
            <GroupEditor
              key={group.id}
              group={group}
              update={(patch) => settings.updateGroup(group.id, patch)}
              remove={() => settings.removeGroup(group.id)}
            />
          ))}
          <button
            type="button"
            onClick={settings.addGroup}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-[var(--border-strong)] py-2 text-xs text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
          >
            <Plus size={13} />
            {t("graph.newGroup")}
          </button>
        </div>
      </details>
      <details>
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-semibold">
          <ChevronDown size={13} />
          {t("graph.forces")}
        </summary>
        <div className="space-y-5 px-4 pb-5">
          <DeferredRange
            label={t("graph.centerForce")}
            value={settings.centerGravity}
            min={0}
            max={2}
            step={0.005}
            precision={3}
            previewValue={(centerForce) =>
              props.previewPhysics({ centerForce })
            }
            setValue={(centerGravity) => settings.patch({ centerGravity })}
          />
          <DeferredRange
            label={t("graph.repelForce")}
            value={settings.nodeRepulsion}
            min={0}
            max={100000}
            step={100}
            previewValue={(repelForce) => props.previewPhysics({ repelForce })}
            setValue={(nodeRepulsion) => settings.patch({ nodeRepulsion })}
          />
          <DeferredRange
            label={t("graph.linkForce")}
            value={settings.linkElasticity}
            min={0.01}
            max={4}
            step={0.01}
            precision={2}
            previewValue={(linkForce) => props.previewPhysics({ linkForce })}
            setValue={(linkElasticity) => settings.patch({ linkElasticity })}
          />
          <DeferredRange
            label={t("graph.linkDistance")}
            value={settings.linkDistance}
            min={10}
            max={600}
            step={1}
            previewValue={(linkDistance) =>
              props.previewPhysics({ linkDistance })
            }
            setValue={(linkDistance) => settings.patch({ linkDistance })}
          />
          <DeferredRange
            label={t("graph.animationDuration")}
            value={settings.animationDuration}
            min={50}
            max={5000}
            step={10}
            previewValue={props.previewAnimationDuration}
            setValue={(animationDuration) =>
              settings.patch({ animationDuration })
            }
          />
        </div>
      </details>
    </aside>
  );
}

/** 单个节点着色分组的查询规则与颜色编辑器组件。 */
function GroupEditor({
  group,
  update,
  remove,
}: {
  group: GraphGroup;
  update: (patch: Partial<GraphGroup>) => void;
  remove: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 rounded-md bg-[var(--surface-muted)] p-2">
      <input
        type="color"
        value={group.color}
        onChange={(event) => update({ color: event.target.value })}
        className="h-6 w-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
        aria-label={t("graph.groupColor")}
      />
      <input
        value={group.query}
        onChange={(event) => update({ query: event.target.value })}
        placeholder={t("graph.groupPlaceholder")}
        className="min-w-0 flex-1 bg-transparent text-xs outline-none"
      />
      <button
        type="button"
        onClick={remove}
        className="text-[var(--text-faint)] hover:text-red-500"
        aria-label={t("graph.deleteGroup")}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
}

/** 布尔开关控件组件，用于切换图谱过滤选项。 */
function Toggle({
  label,
  value,
  setValue,
}: {
  label: string;
  value: boolean;
  setValue: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => setValue(!value)}
      className="flex w-full items-center justify-between rounded-md px-2 py-2 text-xs hover:bg-[var(--surface-muted)]"
    >
      <span>{label}</span>
      <span
        className={`relative h-4 w-7 rounded-full transition ${value ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"}`}
      >
        <span
          className={`absolute top-0.5 h-3 w-3 rounded-full bg-[var(--surface-raised)] shadow transition ${value ? "left-3.5" : "left-0.5"}`}
        />
      </span>
    </button>
  );
}
/** 实时数值滑块控件组件。 */
function Range({
  label,
  value,
  min,
  max,
  step = 1,
  setValue,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  setValue: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[10px] text-[var(--text-faint)]">
        <span>{label}</span>
        <span>{Number.isInteger(value) ? value : value.toFixed(2)}</span>
      </span>
      <input
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => setValue(Number(event.target.value))}
        className="w-full accent-[var(--accent)]"
      />
    </label>
  );
}

/** 延迟提交型数值滑块组件，拖动时仅触发预览并在释放或失焦后持久化提交。 */
function DeferredRange({
  label,
  value,
  min,
  max,
  step = 1,
  precision,
  previewValue,
  setValue,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  precision?: number;
  previewValue?: (value: number) => void;
  setValue: (value: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const interactingRef = useRef(false);

  useEffect(() => {
    if (interactingRef.current) return;
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  /** 更新本地草稿数值并触发实时预览回调。 */
  function updateDraft(next: number) {
    draftRef.current = next;
    setDraft(next);
    previewValue?.(next);
  }

  /** 结束交互并将变更后的草稿值提交至状态存储。 */
  function commit() {
    interactingRef.current = false;
    if (draftRef.current !== value) setValue(draftRef.current);
  }

  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[10px] text-[var(--text-faint)]">
        <span>{label}</span>
        <span>
          {precision === undefined
            ? Number.isInteger(draft)
              ? draft
              : draft.toFixed(2)
            : draft.toFixed(precision)}
        </span>
      </span>
      <input
        type="range"
        value={draft}
        min={min}
        max={max}
        step={step}
        onPointerDown={() => {
          interactingRef.current = true;
        }}
        onChange={(event) => updateDraft(Number(event.target.value))}
        onPointerUp={commit}
        onPointerCancel={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="w-full accent-[var(--accent)]"
      />
    </label>
  );
}

type NodePanelProps = {
  entry: Entry;
  relationships: EntryRelationship[];
  entries: Entry[];
  targetId: string;
  setTargetId: (id: string) => void;
  relationType: RelationshipType;
  setRelationType: (type: RelationshipType) => void;
  direction: RelationshipDirection;
  setDirection: (value: RelationshipDirection) => void;
  status: RelationshipStatus;
  setStatus: (value: RelationshipStatus) => void;
  addRelationship: () => void;
  deleteRelationship: (id: string) => void;
  close: () => void;
  focus: () => void;
  open: () => void;
  openMap: (url: string) => void;
};
/** 根据词条 ID 查找生成式地图国家/省份、历史快照或地标上的跳转定位。 */
function findEntryMapTarget(
  entryId: string,
  generatedMaps: ReturnType<typeof useMapStore.getState>["generatedMaps"],
  snapshots: ReturnType<typeof useMapStore.getState>["snapshots"],
  markers: ReturnType<typeof useMapStore.getState>["markers"],
): { url: string; isWarzone: boolean } | null {
  for (const [mapId, gen] of Object.entries(generatedMaps)) {
    const matchedState = gen.baseStates.find((s) => s.linkedEntryId === entryId);
    if (matchedState) {
      const provId = matchedState.capitalProvinceId ?? gen.provinces[0]?.id ?? null;
      const isWarzone =
        gen.baseWars.some(
          (w) => w.active && (w.attackerStateId === matchedState.id || w.defenderStateId === matchedState.id),
        ) ||
        Object.values(gen.baseProvinces).some(
          (p) => p.ownerStateId === matchedState.id && (p.status === "warzone" || p.status === "besieged"),
        );
      return {
        url: `/map?map=${encodeURIComponent(mapId)}${provId ? `&province=${encodeURIComponent(provId)}` : ""}`,
        isWarzone,
      };
    }
    for (const geom of gen.provinces) {
      const st = gen.baseProvinces[geom.id];
      if (st?.linkedEntryIds.includes(entryId)) {
        return {
          url: `/map?map=${encodeURIComponent(mapId)}&province=${encodeURIComponent(geom.id)}`,
          isWarzone: st.status === "warzone" || st.status === "besieged",
        };
      }
    }
  }
  for (const snap of snapshots) {
    const gen = generatedMaps[snap.mapId];
    if (!gen) continue;
    const matchedState = snap.states.find((s) => s.linkedEntryId === entryId);
    if (matchedState) {
      const provId = matchedState.capitalProvinceId ?? gen.provinces[0]?.id ?? null;
      const isWarzone =
        snap.wars.some(
          (w) => w.active && (w.attackerStateId === matchedState.id || w.defenderStateId === matchedState.id),
        ) ||
        Object.values(snap.provinces).some(
          (p) => p.ownerStateId === matchedState.id && (p.status === "warzone" || p.status === "besieged"),
        );
      return {
        url: `/map?map=${encodeURIComponent(snap.mapId)}&snapshot=${encodeURIComponent(snap.id)}${provId ? `&province=${encodeURIComponent(provId)}` : ""}`,
        isWarzone,
      };
    }
    for (const geom of gen.provinces) {
      const st = snap.provinces[geom.id];
      if (st?.linkedEntryIds.includes(entryId)) {
        return {
          url: `/map?map=${encodeURIComponent(snap.mapId)}&snapshot=${encodeURIComponent(snap.id)}&province=${encodeURIComponent(geom.id)}`,
          isWarzone: st.status === "warzone" || st.status === "besieged",
        };
      }
    }
  }
  const marker = markers.find((m) => m.entryIds.includes(entryId));
  if (marker) {
    return {
      url: `/map?map=${encodeURIComponent(marker.mapId)}&marker=${encodeURIComponent(marker.id)}`,
      isWarzone: false,
    };
  }
  return null;
}

/** 选中节点的侧边详情面板，展示词条摘要、已有关系列表、地图定位及快速新建关系表单。 */
function NodePanel(props: NodePanelProps) {
  const { t } = useI18n();
  const generatedMaps = useMapStore((state) => state.generatedMaps);
  const snapshots = useMapStore((state) => state.snapshots);
  const markers = useMapStore((state) => state.markers);
  const mapTarget = useMemo(
    () => findEntryMapTarget(props.entry.id, generatedMaps, snapshots, markers),
    [generatedMaps, markers, props.entry.id, snapshots],
  );

  return (
    <aside className="ws-panel-enter-right absolute bottom-3 left-3 right-3 top-3 z-20 overflow-y-auto rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface-solid)_96%,transparent)] p-4 text-[var(--text)] shadow-2xl backdrop-blur-xl sm:left-auto sm:w-80">
      <div className="flex items-start gap-3">
        <span
          className="mt-1 h-3 w-3 shrink-0 rounded-full"
          style={{ background: TYPE_COLORS[props.entry.type] }}
        />
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[var(--text-faint)]">
            {t(`type.${props.entry.type}`)}
          </p>
          <h3 className="mt-1 truncate text-lg font-semibold text-[var(--text)]">
            {props.entry.title}
          </h3>
        </div>
        <button
          type="button"
          onClick={props.close}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-faint)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
          aria-label={t("common.close")}
          title={t("common.close")}
        >
          <X size={16} />
        </button>
      </div>
      <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">
        {props.entry.summary || t("common.noSummary")}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={props.focus}
          className="ws-button-secondary h-9 rounded-md text-xs"
        >
          {t("graph.focus")}
        </button>
        <button
          type="button"
          onClick={props.open}
          className="ws-button-primary h-9 rounded-md text-xs"
        >
          {t("graph.openNote")}
        </button>
      </div>
      {mapTarget ? (
        <button
          type="button"
          onClick={() => props.openMap(mapTarget.url)}
          className="ws-button-secondary mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-md text-xs font-semibold"
        >
          {mapTarget.isWarzone ? <Swords size={13} className="text-red-500" /> : <MapPin size={13} className="text-[var(--accent)]" />}
          {t("graph.locateOnMap")}
        </button>
      ) : null}
      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[.14em] text-[var(--text-faint)]">
        {t("graph.linksCount", { count: props.relationships.length })}
      </p>
      <div className="mt-2 space-y-1">
        {props.relationships.map((relationship) => {
          const outgoing = relationship.sourceEntryId === props.entry.id;
          const otherId = outgoing
            ? relationship.targetEntryId
            : relationship.sourceEntryId;
          return (
            <div
              key={relationship.id}
              className="group flex items-center gap-2 rounded-md px-2 py-2 text-xs hover:bg-[var(--surface-muted)]"
            >
              <GitBranch size={13} className="text-[var(--text-faint)]" />
              <span className="min-w-0 flex-1 truncate">
                <b>
                  {t(`relation.${outgoing ? relationship.type : relationship.inverseLabel}`)}
                </b>{" "}
                · {props.entries.find((entry) => entry.id === otherId)?.title}
              </span>
              <button
                type="button"
                onClick={() => props.deleteRelationship(relationship.id)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-red-500 opacity-60 transition hover:bg-red-500/10 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                aria-label={t("graph.deleteRelationship")}
                title={t("graph.deleteRelationship")}
              >
                <Trash2 size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <details className="mt-4 rounded-lg border border-[var(--border)] p-3">
        <summary className="cursor-pointer text-xs font-semibold">
          {t("graph.addLink")}
        </summary>
        <div className="mt-3 space-y-2">
          <SelectMenu
            value={props.targetId}
            onChange={props.setTargetId}
            ariaLabel={t("graph.chooseNote")}
            className="h-10 w-full"
            buttonClassName="text-xs"
            options={[{ value: "", label: t("graph.chooseNote") }, ...props.entries
              .filter((entry) => entry.id !== props.entry.id)
              .map((entry) => ({ value: entry.id, label: entry.title }))]}
          />
          <SelectMenu
            value={props.relationType}
            onChange={(value) => props.setRelationType(value as RelationshipType)}
            ariaLabel={t("graph.addLink")}
            className="h-10 w-full"
            buttonClassName="text-xs"
            options={RELATIONSHIP_TYPES.map((type) => ({ value: type, label: t(`relation.${type}`) }))}
          />
          <div className="grid grid-cols-2 gap-2">
            <SelectMenu
              value={props.direction}
              onChange={(value) => props.setDirection(value as RelationshipDirection)}
              ariaLabel={t("graph.addLink")}
              className="h-10"
              buttonClassName="text-xs"
              options={[{ value: "directed", label: t("graph.directed") }, { value: "mutual", label: t("graph.mutual") }]}
            />
            <SelectMenu
              value={props.status}
              onChange={(value) => props.setStatus(value as RelationshipStatus)}
              ariaLabel={t("graph.addLink")}
              className="h-10"
              buttonClassName="text-xs"
              options={["current", "former", "rumored", "secret"].map((value) => ({ value: value as RelationshipStatus, label: t(`graph.${value}`) }))}
            />
          </div>
          <button
            type="button"
            onClick={props.addRelationship}
            disabled={!props.targetId}
            className="ws-button-primary flex h-9 w-full items-center justify-center gap-2 rounded-md text-xs font-semibold disabled:opacity-40"
          >
            <Plus size={13} />
            {t("graph.addRelationship")}
          </button>
        </div>
      </details>
    </aside>
  );
}

/** 选中关系边的侧边编辑面板，支持修改关系类型、方向、状态、年代与备注及跳转地图战局。 */
function RelationshipPanel({
  relationship,
  entries,
  update,
  close,
  openMap,
  remove,
}: {
  relationship: EntryRelationship;
  entries: Entry[];
  update: (patch: Partial<EntryRelationship>) => void;
  close: () => void;
  openMap: (url: string) => void;
  remove: () => void;
}) {
  const { t } = useI18n();
  const generatedMaps = useMapStore((state) => state.generatedMaps);
  const snapshots = useMapStore((state) => state.snapshots);

  const mapSituationUrl = useMemo(() => {
    const srcId = relationship.sourceEntryId;
    const dstId = relationship.targetEntryId;

    const findProvinceInBundle = (
      states: Array<{ linkedEntryId: string | null; capitalProvinceId: string | null }>,
      provinces: Record<string, { linkedEntryIds: string[] }>,
      targetEntryId: string,
    ): string | null => {
      const stateMatch = states.find((s) => s.linkedEntryId === targetEntryId);
      if (stateMatch?.capitalProvinceId) return stateMatch.capitalProvinceId;
      if (stateMatch) return "__state__";
      for (const [provId, prov] of Object.entries(provinces)) {
        if (prov.linkedEntryIds.includes(targetEntryId)) return provId;
      }
      return null;
    };

    if (relationship.startYear !== null) {
      for (const snap of snapshots) {
        if (snap.year !== relationship.startYear) continue;
        const srcProv = findProvinceInBundle(snap.states, snap.provinces, srcId);
        const dstProv = findProvinceInBundle(snap.states, snap.provinces, dstId);
        if (srcProv || dstProv) {
          const prov = srcProv && srcProv !== "__state__" ? srcProv : (dstProv && dstProv !== "__state__" ? dstProv : null);
          return `/map?map=${encodeURIComponent(snap.mapId)}&snapshot=${encodeURIComponent(snap.id)}${prov ? `&province=${encodeURIComponent(prov)}` : ""}`;
        }
      }
    }

    let fallbackUrl: string | null = null;
    for (const [mapId, gen] of Object.entries(generatedMaps)) {
      const srcProv = findProvinceInBundle(gen.baseStates, gen.baseProvinces, srcId);
      const dstProv = findProvinceInBundle(gen.baseStates, gen.baseProvinces, dstId);
      if (srcProv && dstProv) {
        const prov = srcProv !== "__state__" ? srcProv : (dstProv !== "__state__" ? dstProv : null);
        return `/map?map=${encodeURIComponent(mapId)}${prov ? `&province=${encodeURIComponent(prov)}` : ""}`;
      }
      if ((srcProv || dstProv) && !fallbackUrl) {
        const prov = srcProv && srcProv !== "__state__" ? srcProv : (dstProv && dstProv !== "__state__" ? dstProv : null);
        fallbackUrl = `/map?map=${encodeURIComponent(mapId)}${prov ? `&province=${encodeURIComponent(prov)}` : ""}`;
      }
    }
    for (const snap of snapshots) {
      const srcProv = findProvinceInBundle(snap.states, snap.provinces, srcId);
      const dstProv = findProvinceInBundle(snap.states, snap.provinces, dstId);
      if (srcProv || dstProv) {
        const prov = srcProv && srcProv !== "__state__" ? srcProv : (dstProv && dstProv !== "__state__" ? dstProv : null);
        return `/map?map=${encodeURIComponent(snap.mapId)}&snapshot=${encodeURIComponent(snap.id)}${prov ? `&province=${encodeURIComponent(prov)}` : ""}`;
      }
    }
    return fallbackUrl;
  }, [generatedMaps, relationship.sourceEntryId, relationship.startYear, relationship.targetEntryId, snapshots]);
  const source = entries.find(
    (entry) => entry.id === relationship.sourceEntryId,
  );
  const target = entries.find(
    (entry) => entry.id === relationship.targetEntryId,
  );
  return (
    <aside className="ws-panel-enter-right absolute bottom-3 left-3 right-3 top-3 z-20 overflow-y-auto rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface-solid)_96%,transparent)] p-4 text-[var(--text)] shadow-2xl backdrop-blur-xl sm:bottom-auto sm:left-auto sm:max-h-[calc(100%-1.5rem)] sm:w-80">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[var(--text-faint)]">
          {t("graph.editRelationship")}
        </p>
        <button
          type="button"
          onClick={close}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-faint)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
          aria-label={t("common.close")}
          title={t("common.close")}
        >
          <X size={15} />
        </button>
      </div>
      <div className="mt-3 rounded-lg bg-[var(--surface-muted)] p-3 text-center">
        <b className="block truncate text-sm text-[var(--text)]">{source?.title}</b>
        <div className="my-1.5 text-xs text-[var(--text-faint)]">{relationship.direction === "mutual" ? "↔" : "↓"}</div>
        <b className="block truncate text-sm text-[var(--text)]">{target?.title}</b>
      </div>
      <div className="mt-4 space-y-3">
        <SelectMenu
          value={relationship.type}
          onChange={(value) => {
            const type = value as RelationshipType;
            update({ type, inverseLabel: inverseFor(type) });
          }}
          ariaLabel={t("graph.relationship")}
          className="h-10 w-full"
          buttonClassName="text-xs"
          options={RELATIONSHIP_TYPES.map((type) => ({ value: type, label: t(`relation.${type}`) }))}
        />
        <div className="grid grid-cols-2 gap-2">
          <SelectMenu
            value={relationship.direction}
            onChange={(value) => update({ direction: value as RelationshipDirection })}
            ariaLabel={t("graph.directed")}
            className="h-10"
            buttonClassName="text-xs"
            options={[
              { value: "directed", label: t("graph.directed") },
              { value: "mutual", label: t("graph.mutual") },
            ]}
          />
          <SelectMenu
            value={relationship.status}
            onChange={(value) => update({ status: value as RelationshipStatus })}
            ariaLabel={t("timeline.status")}
            className="h-10"
            buttonClassName="text-xs"
            options={["current", "former", "rumored", "secret"].map((value) => ({
              value: value as RelationshipStatus,
              label: t(`graph.${value}`),
            }))}
          />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="block text-[10px] text-[var(--text-faint)]">
            {t("graph.strength")}
            <input
              type="number"
              min={1}
              max={5}
              value={relationship.strength ?? ""}
              onChange={(event) =>
                update({
                  strength: event.target.value
                    ? Math.min(5, Math.max(1, Number(event.target.value)))
                    : null,
                })
              }
              placeholder="1–5"
              className="ws-input mt-1 h-9 w-full rounded-md px-2 text-xs"
            />
          </label>
          <label className="block text-[10px] text-[var(--text-faint)]">
            {t("graph.startYear")}
            <input
              type="number"
              value={relationship.startYear ?? ""}
              onChange={(event) =>
                update({ startYear: event.target.value ? Number(event.target.value) : null })
              }
              className="ws-input mt-1 h-9 w-full rounded-md px-2 text-xs"
            />
          </label>
          <label className="block text-[10px] text-[var(--text-faint)]">
            {t("graph.endYear")}
            <input
              type="number"
              value={relationship.endYear ?? ""}
              onChange={(event) =>
                update({ endYear: event.target.value ? Number(event.target.value) : null })
              }
              className="ws-input mt-1 h-9 w-full rounded-md px-2 text-xs"
            />
          </label>
        </div>
        <label className="block text-[10px] text-[var(--text-faint)]">
          {t("graph.relationshipNotes")}
          <textarea
            value={relationship.description}
            onChange={(event) => update({ description: event.target.value })}
            rows={3}
            className="ws-input mt-1 w-full rounded-md p-2 text-xs"
          />
        </label>
      </div>
      {mapSituationUrl ? (
        <button
          type="button"
          onClick={() => openMap(mapSituationUrl)}
          className="ws-button-secondary mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-md text-xs font-semibold"
        >
          <Swords size={13} className="text-[var(--accent)]" />
          {t("graph.viewSituationOnMap")}
        </button>
      ) : null}
      <button
        type="button"
        onClick={remove}
        className="mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-md bg-red-500/10 text-xs font-semibold text-red-500 hover:bg-red-500/15"
      >
        <Trash2 size={13} />
        {t("graph.deleteRelationship")}
      </button>
    </aside>
  );
}
