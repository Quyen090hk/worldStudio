import type { CanvasCard, CanvasConnection } from "../canvas/types";
import type { Entry } from "../entries/types";
import type { EntryRelationship } from "../graph/types";
import type {
  GeneratedMapData,
  MapConnection,
  MapHistoricalSnapshot,
  MapLayer,
  MapMarker,
  WorldMap,
} from "../map/types";
import type { TimelineItem } from "../timeline/types";

export type DataHealthSnapshot = {
  entries: Entry[];
  relationships: EntryRelationship[];
  timelineItems: TimelineItem[];
  maps: WorldMap[];
  activeMapId: string;
  layers: MapLayer[];
  markers: MapMarker[];
  mapConnections: MapConnection[];
  generatedMaps?: Record<string, GeneratedMapData>;
  snapshots?: MapHistoricalSnapshot[];
  activeSnapshotByMap?: Record<string, string | null>;
  canvasCards: CanvasCard[];
  canvasConnections: CanvasConnection[];
};

export type DataHealthReport = {
  relationships: number;
  timeline: number;
  mapLayers: number;
  mapMarkers: number;
  mapEntryReferences: number;
  mapConnections: number;
  mapSnapshots: number;
  canvasCards: number;
  canvasConnections: number;
  activeMap: number;
  total: number;
};

/** 扫描工作区各模块数据快照中的悬空引用与无效状态并返回健康报告。 */
export function scanWorkspaceHealth(data: DataHealthSnapshot): DataHealthReport {
  const entryIds = new Set(data.entries.map((entry) => entry.id));
  const mapIds = new Set(data.maps.map((map) => map.id));
  const layersById = new Map(data.layers.map((layer) => [layer.id, layer]));
  const validMarkers = data.markers.filter((marker) =>
    mapIds.has(marker.mapId) && layersById.get(marker.layerId)?.mapId === marker.mapId,
  );
  const markersById = new Map(validMarkers.map((marker) => [marker.id, marker]));
  const timelineIds = new Set(data.timelineItems.map((item) => item.id));
  const snapshots = data.snapshots ?? [];
  const snapshotIds = new Set(snapshots.filter((s) => mapIds.has(s.mapId)).map((s) => s.id));
  const generatedMaps = data.generatedMaps ?? {};
  const activeSnapshotByMap = data.activeSnapshotByMap ?? {};
  const cardIds = new Set(data.canvasCards.filter((card) => card.kind === "note" || entryIds.has(card.entryId)).map((card) => card.id));

  let generatedEntryRefs = 0;
  let orphanedGeneratedMaps = 0;
  for (const [mapId, gen] of Object.entries(generatedMaps)) {
    if (!mapIds.has(mapId)) {
      orphanedGeneratedMaps += 1;
      continue;
    }
    for (const s of gen.baseStates) {
      if (s.linkedEntryId && !entryIds.has(s.linkedEntryId)) generatedEntryRefs += 1;
    }
    for (const p of Object.values(gen.baseProvinces)) {
      generatedEntryRefs += p.linkedEntryIds.filter((id) => !entryIds.has(id)).length;
    }
  }

  let orphanedSnapshots = 0;
  let snapshotEntryRefs = 0;
  for (const snap of snapshots) {
    if (!mapIds.has(snap.mapId) || (snap.timelineItemId && !timelineIds.has(snap.timelineItemId))) {
      orphanedSnapshots += 1;
    }
    for (const s of snap.states) {
      if (s.linkedEntryId && !entryIds.has(s.linkedEntryId)) snapshotEntryRefs += 1;
    }
    for (const p of Object.values(snap.provinces)) {
      snapshotEntryRefs += p.linkedEntryIds.filter((id) => !entryIds.has(id)).length;
    }
  }

  const orphanedActiveSnapshots = Object.entries(activeSnapshotByMap).filter(
    ([mapId, snapId]) => !mapIds.has(mapId) || (snapId !== null && !snapshotIds.has(snapId)),
  ).length;

  const timelineInvalidMapRefs = data.timelineItems.filter(
    (item) =>
      (item.mapId && !mapIds.has(item.mapId)) ||
      (item.mapSnapshotId && !snapshotIds.has(item.mapSnapshotId)),
  ).length;

  const report = {
    relationships: data.relationships.filter(
      (item) => !entryIds.has(item.sourceEntryId) || !entryIds.has(item.targetEntryId),
    ).length,
    timeline:
      data.timelineItems.filter((item) => item.entryId !== null && !entryIds.has(item.entryId)).length +
      timelineInvalidMapRefs,
    mapLayers: data.layers.filter((layer) => !mapIds.has(layer.mapId)).length,
    mapMarkers: data.markers.length - validMarkers.length,
    mapEntryReferences:
      data.markers.reduce(
        (count, marker) => count + marker.entryIds.filter((id) => !entryIds.has(id)).length,
        0,
      ) +
      generatedEntryRefs +
      snapshotEntryRefs,
    mapConnections: data.mapConnections.filter(
      (item) =>
        !mapIds.has(item.mapId) ||
        markersById.get(item.fromMarkerId)?.mapId !== item.mapId ||
        markersById.get(item.toMarkerId)?.mapId !== item.mapId,
    ).length,
    mapSnapshots: orphanedGeneratedMaps + orphanedSnapshots + orphanedActiveSnapshots,
    canvasCards: data.canvasCards.filter(
      (card) => card.kind === "entry" && !entryIds.has(card.entryId),
    ).length,
    canvasConnections: data.canvasConnections.filter(
      (item) => item.fromCardId === item.toCardId || !cardIds.has(item.fromCardId) || !cardIds.has(item.toCardId),
    ).length,
    activeMap: data.maps.length > 0 && !mapIds.has(data.activeMapId) ? 1 : 0,
  };
  return { ...report, total: Object.values(report).reduce((sum, value) => sum + value, 0) };
}
