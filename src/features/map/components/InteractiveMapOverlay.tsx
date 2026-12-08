import { Link2, Swords } from "lucide-react";
import { useMemo, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useI18n } from "../../../shared/i18n";
import { BIOME_HEX, BIOME_NAMES, BIOME_NAMES_ZH } from "../generator/climateBiomesRivers";
import type {
  GeneratedMapData,
  MapProvinceGeometry,
  MapStateRecord,
  MapViewStyle,
  MapWarRecord,
  ProvinceStageState,
  ProvinceStatus,
} from "../types";

export type MapEditorTool = "select" | "paint-owner" | "paint-warzone";

const STATUS_BADGE_COLORS: Record<ProvinceStatus, string> = {
  peace: "#3b82f6",
  warzone: "#dc2626",
  occupied: "#d97706",
  besieged: "#b91c1c",
  rebellion: "#9333ea",
  treaty: "#0d9488",
  devastated: "#57534e",
};

/** 将省份多边形环列表转换为 SVG `<path>` 的 `d` 字符串。 */
function ringsToPathData(rings: Array<Array<[number, number]>>): string {
  return rings
    .filter((ring) => ring.length >= 3)
    .map((ring) => {
      const head = `M${ring[0][0]},${ring[0][1]}`;
      const body = ring
        .slice(1)
        .map((pt) => `L${pt[0]},${pt[1]}`)
        .join("");
      return `${head}${body}Z`;
    })
    .join(" ");
}

/** 计算每个国家的加权几何质心，用于渲染国家名称标签。 */
function computeStateLabelAnchors(
  provinces: MapProvinceGeometry[],
  stageProvinces: Record<string, ProvinceStageState>,
  states: MapStateRecord[],
) {
  const accum = new Map<string, { sx: number; sy: number; area: number }>();
  for (const geom of provinces) {
    const ownerId = stageProvinces[geom.id]?.ownerStateId;
    if (!ownerId) continue;
    const prev = accum.get(ownerId) ?? { sx: 0, sy: 0, area: 0 };
    prev.sx += geom.center[0] * geom.area;
    prev.sy += geom.center[1] * geom.area;
    prev.area += geom.area;
    accum.set(ownerId, prev);
  }
  return states
    .map((state) => {
      const box = accum.get(state.id);
      if (!box || box.area <= 0) return null;
      return {
        state,
        x: box.sx / box.area,
        y: box.sy / box.area,
      };
    })
    .filter((item): item is { state: MapStateRecord; x: number; y: number } => item !== null);
}

/**
 * 交互式矢量省份覆盖层：
 * - 支持多视图着色（融合 / 政区 / 地形 / 群系）；
 * - 主动高亮交战区斜向警戒条纹、前线边界与交战徽章；
 * - 鼠标悬停时在顶层单独渲染平滑「边缘抬高 + 投影」动效，并显示信息浮卡；
 * - 编辑模式下支持点击选区编写描述，或用画笔涂刷归属/交战区。
 */
export function InteractiveMapOverlay({
  data,
  states,
  provinces: stageProvinces,
  wars,
  viewStyle,
  showLabels,
  editMode,
  activeTool,
  selectedProvinceId,
  hoveredProvinceId,
  highlightedProvinceIds,
  entryTitleById,
  onHoverProvince,
  onSelectOrPaintProvince,
  onFocusProvince,
}: {
  data: GeneratedMapData;
  states: MapStateRecord[];
  provinces: Record<string, ProvinceStageState>;
  wars?: MapWarRecord[];
  viewStyle: MapViewStyle;
  showLabels: boolean;
  editMode: boolean;
  activeTool: MapEditorTool;
  selectedProvinceId: string | null;
  hoveredProvinceId: string | null;
  highlightedProvinceIds?: ReadonlySet<string>;
  entryTitleById?: ReadonlyMap<string, string>;
  onHoverProvince: (id: string | null) => void;
  onSelectOrPaintProvince: (id: string) => void;
  onFocusProvince?: (id: string) => void;
}) {
  const { locale, t } = useI18n();
  const reduceMotion = useReducedMotion();
  const [paintingDown, setPaintingDown] = useState(false);

  const stateById = useMemo(() => new Map(states.map((s) => [s.id, s])), [states]);
  const capitalProvinceIds = useMemo(
    () => new Set(states.map((s) => s.capitalProvinceId).filter((id): id is string => Boolean(id))),
    [states],
  );

  const provincePaths = useMemo(
    () =>
      data.provinces.map((geom) => ({
        geom,
        d: ringsToPathData(geom.rings),
      })),
    [data.provinces],
  );

  const pathById = useMemo(
    () => new Map(provincePaths.map((item) => [item.geom.id, item])),
    [provincePaths],
  );

  const stateAnchors = useMemo(
    () => computeStateLabelAnchors(data.provinces, stageProvinces, states),
    [data.provinces, stageProvinces, states],
  );

  const hoveredItem = hoveredProvinceId ? pathById.get(hoveredProvinceId) ?? null : null;
  const hoveredStage = hoveredProvinceId ? stageProvinces[hoveredProvinceId] ?? null : null;
  const hoveredOwner = hoveredStage?.ownerStateId ? stateById.get(hoveredStage.ownerStateId) ?? null : null;
  const hoveredContested = hoveredStage?.contestedWithStateId
    ? stateById.get(hoveredStage.contestedWithStateId) ?? null
    : null;
  const hoveredWars = useMemo(() => {
    if (!hoveredItem || !hoveredStage || !wars?.length) return [];
    const involved = new Set([hoveredStage.ownerStateId, hoveredStage.contestedWithStateId].filter(Boolean));
    if (involved.size === 0) return [];
    return wars.filter((w) => w.active && (involved.has(w.attackerStateId) || involved.has(w.defenderStateId)));
  }, [hoveredItem, hoveredStage, wars]);
  const hoveredEntryTitles = useMemo(() => {
    if (!hoveredStage?.linkedEntryIds.length || !entryTitleById) return [];
    return hoveredStage.linkedEntryIds
      .map((id) => entryTitleById.get(id))
      .filter((title): title is string => Boolean(title));
  }, [entryTitleById, hoveredStage]);

  const isBrushTool = editMode && (activeTool === "paint-owner" || activeTool === "paint-warzone");

  /** 计算单个省份在当前视图模式下的填充颜色与透明度。 */
  function resolveFill(geom: MapProvinceGeometry, stage: ProvinceStageState | undefined) {
    if (viewStyle === "terrain") {
      return { fill: "transparent", opacity: 0 };
    }
    if (viewStyle === "biome") {
      return { fill: BIOME_HEX[geom.biomeId] ?? "#88a472", opacity: 0.72 };
    }
    const owner = stage?.ownerStateId ? stateById.get(stage.ownerStateId) : undefined;
    const fill = stage?.customColor || owner?.color || "#b8ad94";
    return {
      fill,
      opacity: viewStyle === "political" ? 0.84 : 0.52,
    };
  }

  return (
    <div
      className="pointer-events-none absolute inset-0"
      onPointerUp={() => setPaintingDown(false)}
      onPointerLeave={() => {
        setPaintingDown(false);
        onHoverProvince(null);
      }}
    >
      <svg
        viewBox={`0 0 ${data.width} ${data.height}`}
        preserveAspectRatio="none"
        style={{ pointerEvents: "auto" }}
        className="h-full w-full"
        onPointerUp={() => setPaintingDown(false)}
      >
        <defs>
          <pattern
            id="ws-warzone-hatch"
            width="18"
            height="18"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(42)"
          >
            <rect width="18" height="18" fill="rgba(220, 38, 38, 0.14)" />
            <line x1="0" y1="0" x2="0" y2="18" stroke="rgba(220, 38, 38, 0.75)" strokeWidth="5.5" />
          </pattern>
          <pattern
            id="ws-occupied-hatch"
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-40)"
          >
            <rect width="16" height="16" fill="rgba(217, 119, 6, 0.14)" />
            <line x1="0" y1="0" x2="0" y2="16" stroke="rgba(217, 119, 6, 0.68)" strokeWidth="4" />
          </pattern>
          <pattern
            id="ws-devastated-hatch"
            width="14"
            height="14"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="14" height="14" fill="rgba(41, 37, 36, 0.34)" />
            <line x1="0" y1="0" x2="0" y2="14" stroke="rgba(24, 24, 27, 0.55)" strokeWidth="3.2" />
          </pattern>
          <filter id="ws-lift-shadow" x="-18%" y="-18%" width="136%" height="144%">
            <feDropShadow dx="0" dy="9" stdDeviation="6" floodColor="#09090b" floodOpacity="0.52" />
          </filter>
        </defs>

        {/* 1. 基础省份多边形层 */}
        <g>
          {provincePaths.map(({ geom, d }) => {
            const stage = stageProvinces[geom.id];
            const { fill, opacity } = resolveFill(geom, stage);
            const status = stage?.status ?? "peace";
            const isSelected = selectedProvinceId === geom.id;
            const isHighlighted = highlightedProvinceIds?.has(geom.id) ?? false;
            const isWar = status === "warzone" || status === "besieged";
            return (
              <g
                key={geom.id}
                onPointerEnter={() => {
                  onHoverProvince(geom.id);
                  if (paintingDown && isBrushTool) {
                    onSelectOrPaintProvince(geom.id);
                  }
                }}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  if (isBrushTool) {
                    event.stopPropagation();
                    setPaintingDown(true);
                    onSelectOrPaintProvince(geom.id);
                  }
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!isBrushTool) {
                    onSelectOrPaintProvince(geom.id);
                  }
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  onFocusProvince?.(geom.id);
                }}
                style={{ cursor: isBrushTool ? "crosshair" : "pointer" }}
              >
                <path
                  d={d}
                  fill={fill}
                  fillOpacity={opacity}
                  stroke={isSelected ? "#f59e0b" : isWar ? "#dc2626" : "rgba(24, 24, 27, 0.34)"}
                  strokeWidth={isSelected ? 3.2 : isWar ? 2.4 : 1.1}
                  strokeLinejoin="round"
                />
                {status === "warzone" || status === "besieged" ? (
                  <path
                    d={d}
                    fill="url(#ws-warzone-hatch)"
                    stroke="#ef4444"
                    strokeWidth={status === "besieged" ? 2.8 : 2}
                    strokeDasharray={status === "besieged" ? "7 4" : undefined}
                    pointerEvents="none"
                  />
                ) : status === "occupied" ? (
                  <path
                    d={d}
                    fill="url(#ws-occupied-hatch)"
                    stroke="#d97706"
                    strokeWidth={1.8}
                    pointerEvents="none"
                  />
                ) : status === "devastated" ? (
                  <path
                    d={d}
                    fill="url(#ws-devastated-hatch)"
                    stroke="#57534e"
                    strokeWidth={1.6}
                    pointerEvents="none"
                  />
                ) : status === "rebellion" ? (
                  <path
                    d={d}
                    fill="rgba(147, 51, 234, 0.22)"
                    stroke="#9333ea"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    pointerEvents="none"
                  />
                ) : status === "treaty" ? (
                  <path
                    d={d}
                    fill="rgba(13, 148, 136, 0.16)"
                    stroke="#0d9488"
                    strokeWidth={1.8}
                    strokeDasharray="6 3"
                    pointerEvents="none"
                  />
                ) : null}
                {isHighlighted ? (
                  <path
                    d={d}
                    fill="rgba(245, 158, 11, 0.14)"
                    stroke="#f59e0b"
                    strokeWidth={3.4}
                    strokeDasharray="8 4"
                    strokeLinejoin="round"
                    pointerEvents="none"
                  />
                ) : null}
              </g>
            );
          })}
        </g>

        {/* 2. 交战区中心视觉徽标、首都星标与设定词条标识 */}
        <g pointerEvents="none">
          {data.provinces.map((geom) => {
            const stage = stageProvinces[geom.id];
            const status = stage?.status ?? "peace";
            const isCapital = capitalProvinceIds.has(geom.id);
            const hasLinkedEntries = (stage?.linkedEntryIds.length ?? 0) > 0;
            if (status === "peace" && !isCapital && !hasLinkedEntries) return null;
            const color = STATUS_BADGE_COLORS[status];
            return (
              <g key={`badge-${geom.id}`}>
                {status !== "peace" ? (
                  <g transform={`translate(${geom.center[0]}, ${geom.center[1]})`}>
                    <circle r={11} fill={color} stroke="#ffffff" strokeWidth={2} opacity={0.94} />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#ffffff"
                      fontSize={10}
                      fontWeight={700}
                    >
                      {status === "warzone" ? "⚔" : status === "besieged" ? "🛡" : status === "occupied" ? "⚑" : status === "rebellion" ? "!" : status === "treaty" ? "✦" : "✕"}
                    </text>
                  </g>
                ) : null}
                {isCapital ? (
                  <g
                    transform={`translate(${geom.center[0] + (status !== "peace" ? -12 : 0)}, ${geom.center[1] + (status !== "peace" ? -11 : 0)})`}
                  >
                    <circle r={8.5} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.6} opacity={0.96} />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#ffffff"
                      fontSize={9}
                      fontWeight={700}
                    >
                      ★
                    </text>
                  </g>
                ) : null}
                {hasLinkedEntries ? (
                  <g
                    transform={`translate(${geom.center[0] + (status !== "peace" || isCapital ? 12 : 0)}, ${geom.center[1] + (status !== "peace" || isCapital ? -11 : 0)})`}
                  >
                    <circle r={5.5} fill="#0ea5e9" stroke="#ffffff" strokeWidth={1.5} opacity={0.96} />
                  </g>
                ) : null}
              </g>
            );
          })}
        </g>

        {/* 3. 悬停区块「边缘抬高」动效层（独立置顶绘制以产生立体隆起与阴影） */}
        {hoveredItem ? (
          <g
            key={`lift-${hoveredItem.geom.id}`}
            pointerEvents="none"
            style={{
              transformOrigin: `${hoveredItem.geom.center[0]}px ${hoveredItem.geom.center[1]}px`,
              transform: reduceMotion ? "none" : "translateY(-6px) scale(1.015)",
              transition: reduceMotion ? "none" : "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            {/* 底部立体厚度边 */}
            <path
              d={hoveredItem.d}
              transform={reduceMotion ? undefined : "translate(0, 5)"}
              fill="rgba(15, 23, 42, 0.55)"
              stroke="rgba(15, 23, 42, 0.72)"
              strokeWidth={2.5}
              filter="url(#ws-lift-shadow)"
            />
            {/* 抬高的区块本体与亮色描边 */}
            {(() => {
              const { fill, opacity } = resolveFill(hoveredItem.geom, hoveredStage ?? undefined);
              const isWar = hoveredStage?.status === "warzone" || hoveredStage?.status === "besieged";
              return (
                <>
                  <path
                    d={hoveredItem.d}
                    fill={fill === "transparent" ? "rgba(255, 255, 255, 0.2)" : fill}
                    fillOpacity={Math.min(0.95, Math.max(0.32, opacity + 0.26))}
                    stroke={isWar ? "#ef4444" : "#fde68a"}
                    strokeWidth={3.6}
                    strokeLinejoin="round"
                  />
                  {isWar ? (
                    <path d={hoveredItem.d} fill="url(#ws-warzone-hatch)" stroke="#ffffff" strokeWidth={1.4} />
                  ) : null}
                </>
              );
            })()}
          </g>
        ) : null}

        {/* 4. 国家与省份标签层 */}
        {showLabels ? (
          <g pointerEvents="none">
            {stateAnchors.map(({ state, x, y }) => (
              <text
                key={`label-${state.id}`}
                x={x}
                y={y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={22}
                fontWeight={700}
                fill="#18181b"
                stroke="rgba(255, 255, 255, 0.88)"
                strokeWidth={5.5}
                paintOrder="stroke"
                style={{ letterSpacing: "0.06em" }}
              >
                {state.name}
              </text>
            ))}
          </g>
        ) : null}
      </svg>

      {/* 5. 悬停区块浮动信息卡 */}
      {hoveredItem ? (
        <div
          className="pointer-events-none absolute right-3 top-3 z-20 w-72 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-solid)] p-3 shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: hoveredOwner?.color ?? "#94a3b8" }}
                />
                <p className="truncate text-sm font-bold text-[var(--text)]">
                  {hoveredStage?.name || hoveredItem.geom.name}
                </p>
              </div>
              <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                {hoveredOwner ? hoveredOwner.name : t("map.unclaimedLand")} · {t("map.capitalLabel")}:{" "}
                {hoveredStage?.capitalName || hoveredItem.geom.capitalName}
              </p>
            </div>
            {hoveredStage && hoveredStage.status !== "peace" ? (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-white"
                style={{ background: STATUS_BADGE_COLORS[hoveredStage.status] }}
              >
                {hoveredStage.status === "warzone" ? <Swords size={10} /> : null}
                {t(`map.status.${hoveredStage.status}`)}
              </span>
            ) : null}
          </div>

          {hoveredContested ? (
            <p className="mt-1.5 text-xs font-semibold text-red-500">
              {t("map.contestedAgainst", { state: hoveredContested.name })}
            </p>
          ) : null}

          {hoveredWars.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {hoveredWars.slice(0, 2).map((war) => (
                <span
                  key={war.id}
                  className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-500"
                >
                  <Swords size={10} />
                  <span className="truncate">{war.name}</span>
                </span>
              ))}
            </div>
          ) : null}

          <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-[var(--text-faint)]">
            <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5">
              {t(`map.terrain.${hoveredItem.geom.terrain}`)} · {hoveredItem.geom.avgElevation}m
            </span>
            <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5">
              {locale === "zh-CN"
                ? (BIOME_NAMES_ZH[hoveredItem.geom.biomeId] ?? BIOME_NAMES_ZH[0])
                : (BIOME_NAMES[hoveredItem.geom.biomeId] ?? BIOME_NAMES[0])}
            </span>
          </div>

          {hoveredEntryTitles.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1">
              {hoveredEntryTitles.slice(0, 3).map((title) => (
                <span
                  key={title}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-strong)]"
                >
                  <Link2 size={10} />
                  {title}
                </span>
              ))}
              {hoveredEntryTitles.length > 3 ? (
                <span className="rounded-full bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-faint)]">
                  +{hoveredEntryTitles.length - 3}
                </span>
              ) : null}
            </div>
          ) : null}

          <p className="mt-2 line-clamp-3 text-xs leading-5 text-[var(--text-muted)]">
            {hoveredStage?.description?.trim()
              ? hoveredStage.description
              : editMode
                ? t("map.hoverEditHint")
                : t("map.hoverNoDescription")}
          </p>
          {onFocusProvince && !isBrushTool ? (
            <p className="mt-1.5 text-[11px] text-[var(--text-faint)]">
              {t("map.doubleClickFocusHint")}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
