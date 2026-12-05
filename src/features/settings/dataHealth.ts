import type { CanvasCard, CanvasConnection } from "../canvas/types";
import type { Entry } from "../entries/types";
import type { EntryRelationship } from "../graph/types";
import type { MapConnection, MapLayer, MapMarker, WorldMap } from "../map/types";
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
  const cardIds = new Set(data.canvasCards.filter((card) => card.kind === "note" || entryIds.has(card.entryId)).map((card) => card.id));
  const report = {
    relationships: data.relationships.filter(
      (item) => !entryIds.has(item.sourceEntryId) || !entryIds.has(item.targetEntryId),
    ).length,
    timeline: data.timelineItems.filter((item) => item.entryId !== null && !entryIds.has(item.entryId)).length,
    mapLayers: data.layers.filter((layer) => !mapIds.has(layer.mapId)).length,
    mapMarkers: data.markers.length - validMarkers.length,
    mapEntryReferences: data.markers.reduce(
      (count, marker) => count + marker.entryIds.filter((id) => !entryIds.has(id)).length,
      0,
    ),
    mapConnections: data.mapConnections.filter(
      (item) =>
        !mapIds.has(item.mapId) ||
        markersById.get(item.fromMarkerId)?.mapId !== item.mapId ||
        markersById.get(item.toMarkerId)?.mapId !== item.mapId,
    ).length,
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
