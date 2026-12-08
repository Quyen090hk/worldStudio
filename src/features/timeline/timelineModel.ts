import type { Entry, EntryType } from "../entries/types";
import type { EntryRelationship } from "../graph/types";
import type {
  TimelineCategory,
  TimelineCertainty,
  TimelineItem,
  TimelineLane,
  WorldYearFormat,
} from "./types";
import type { Locale } from "../../shared/i18n";

export const DEFAULT_TIMELINE_LANES: TimelineLane[] = [
  { id: "Politics & Power", name: "Politics & Power", color: "#8e78a8" },
  { id: "Conflict", name: "Conflict", color: "#b75b57" },
  { id: "Culture & Faith", name: "Culture & Faith", color: "#b08a52" },
  { id: "Exploration", name: "Exploration", color: "#668f98" },
  { id: "Catastrophe", name: "Catastrophe", color: "#8f665d" },
  { id: "Lives", name: "Lives", color: "#78906a" },
  { id: "Other", name: "Other", color: "#777780" },
];

export const DEFAULT_WORLD_YEAR_FORMAT: WorldYearFormat = {
  beforeSuffix: "BCE",
  afterSuffix: "",
  zeroLabel: "0",
};

/** 判断给定泳道是否为系统内置默认分类泳道。 */
export function isDefaultTimelineLane(lane: Pick<TimelineLane, "id" | "name">) {
  return lane.id === lane.name && DEFAULT_TIMELINE_LANES.some((item) => item.id === lane.id);
}

export const TIMELINE_CATEGORY_COLORS = Object.fromEntries(
  DEFAULT_TIMELINE_LANES.map((lane) => [lane.id, lane.color]),
) as Record<string, string>;

/** 根据词条类型推断兼容旧数据的时间线默认分类。 */
function defaultCategory(type: EntryType): TimelineCategory {
  if (type === "Character") return "Lives";
  if (type === "Location") return "Exploration";
  if (type === "Organization") return "Politics & Power";
  return "Other";
}

export type ResolvedTimelineItem = {
  id: string;
  source: "entry" | "relationship";
  entryId: string | null;
  relationshipId: string | null;
  focusEntryId: string | null;
  title: string;
  summary: string;
  tags: string[];
  entryType: EntryType | null;
  lane: TimelineCategory | "Relationships";
  startYear: number;
  endYear: number | null;
  color: string;
  importance: 1 | 2 | 3 | 4 | 5;
  certainty: TimelineCertainty;
  mapId: string | null;
  mapSnapshotId: string | null;
  previewImageDataUrl: string | null;
};

/** 将时间线条目与关联关系合并解析为统一的可渲染时间线项目列表。 */
export function resolveTimelineItems(
  items: TimelineItem[],
  entries: Entry[],
  relationships: EntryRelationship[],
  lanes: TimelineLane[] = DEFAULT_TIMELINE_LANES,
): ResolvedTimelineItem[] {
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  const laneColors = new Map(lanes.map((lane) => [lane.id, lane.color]));
  const entryItems = items.flatMap<ResolvedTimelineItem>((item) => {
    const entry = item.entryId ? entriesById.get(item.entryId) : undefined;
    if (item.entryId && !entry) return [];
    const requestedCategory = item.category ?? (entry ? defaultCategory(entry.type) : "Other");
    // Legacy records derive their lane from the entry type. That default lane
    // can be removed later, so keep those records visible in a remaining lane.
    const category = laneColors.has(requestedCategory)
      ? requestedCategory
      : lanes[0]?.id ?? requestedCategory;
    return [
      {
        id: item.id,
        source: "entry",
        entryId: entry?.id ?? null,
        relationshipId: null,
        focusEntryId: entry?.id ?? null,
        title: item.title.trim() || entry?.title || "Untitled event",
        summary: item.description || entry?.summary || "",
        tags: entry?.tags ?? [],
        entryType: entry?.type ?? null,
        lane: category,
        startYear: item.startYear,
        endYear: item.endYear,
        color:
          item.color ??
          laneColors.get(category) ?? TIMELINE_CATEGORY_COLORS.Other,
        importance: item.importance ?? 3,
        certainty: item.certainty ?? "canon",
        mapId: item.mapId ?? null,
        mapSnapshotId: item.mapSnapshotId ?? null,
        previewImageDataUrl: item.previewImageDataUrl ?? null,
      },
    ];
  });

  const relationshipItems = relationships.flatMap<ResolvedTimelineItem>(
    (relationship) => {
      if (relationship.startYear === null && relationship.endYear === null)
        return [];
      const source = entriesById.get(relationship.sourceEntryId);
      const target = entriesById.get(relationship.targetEntryId);
      if (!source || !target) return [];
      const startYear = relationship.startYear ?? relationship.endYear!;
      const endYear =
        relationship.startYear === null ? null : relationship.endYear;
      return [
        {
          id: `relationship-${relationship.id}`,
          source: "relationship",
          entryId: null,
          relationshipId: relationship.id,
          focusEntryId: source.id,
          title: `${source.title} · ${relationship.type} · ${target.title}`,
          summary: relationship.description,
          tags: relationship.tags,
          entryType: null,
          lane: "Relationships",
          startYear,
          endYear,
          color: relationship.status === "secret" ? "#9f7ab6" : "#777780",
          importance: 3,
          certainty:
            relationship.status === "rumored" ||
            relationship.status === "secret"
              ? "rumored"
              : "canon",
          mapId: null,
          mapSnapshotId: null,
          previewImageDataUrl: null,
        },
      ];
    },
  );

  return [...entryItems, ...relationshipItems];
}

/** 根据当前屏幕跨越年数计算适合刻度尺显示的规整年份步长。 */
export function niceYearStep(yearsPerScreen: number) {
  const rough = yearsPerScreen / 8;
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 0.0001)));
  const normalized = rough / power;
  const multiple =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return multiple * power;
}

/** 按世界纪年格式配置将数值年份格式化为可读字符串。 */
export function formatWorldYear(
  year: number,
  locale: Locale = "en-US",
  format: WorldYearFormat = DEFAULT_WORLD_YEAR_FORMAT,
) {
  if (Math.abs(year) < 0.001) return format.zeroLabel || "0";
  const absolute = Math.abs(year);
  const formatted = Number.isInteger(absolute)
    ? absolute.toLocaleString(locale)
    : absolute.toLocaleString(locale, { maximumFractionDigits: 2 });
  const suffix = year < 0 ? format.beforeSuffix.trim() : format.afterSuffix.trim();
  return suffix ? `${formatted} ${suffix}` : formatted;
}
