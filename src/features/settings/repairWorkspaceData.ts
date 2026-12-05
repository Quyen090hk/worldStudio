import { useCanvasStore } from "../canvas/stores/useCanvasStore";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { useMapStore } from "../map/stores/useMapStore";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";

/** 清理关系、时间线、地图和白板中的悬空引用并修复当前活跃地图 ID。 */
export function repairWorkspaceData() {
  const entryIds = new Set(useEntryStore.getState().entries.map((entry) => entry.id));

  useRelationshipStore.setState((state) => ({
    relationships: state.relationships.filter(
      (item) => entryIds.has(item.sourceEntryId) && entryIds.has(item.targetEntryId),
    ),
  }));
  useTimelineStore.setState((state) => ({
    items: state.items.filter((item) => item.entryId === null || entryIds.has(item.entryId)),
  }));

  useMapStore.setState((state) => {
    const mapIds = new Set(state.maps.map((map) => map.id));
    const layers = state.layers.filter((layer) => mapIds.has(layer.mapId));
    const layersById = new Map(layers.map((layer) => [layer.id, layer]));
    const markers = state.markers
      .filter((marker) => mapIds.has(marker.mapId) && layersById.get(marker.layerId)?.mapId === marker.mapId)
      .map((marker) => ({
        ...marker,
        entryIds: marker.entryIds.filter((id) => entryIds.has(id)),
      }));
    const markersById = new Map(markers.map((marker) => [marker.id, marker]));
    return {
      layers,
      markers,
      connections: state.connections.filter(
        (item) =>
          mapIds.has(item.mapId) &&
          markersById.get(item.fromMarkerId)?.mapId === item.mapId &&
          markersById.get(item.toMarkerId)?.mapId === item.mapId,
      ),
      activeMapId: mapIds.has(state.activeMapId)
        ? state.activeMapId
        : (state.maps[0]?.id ?? ""),
    };
  });

  useCanvasStore.setState((state) => {
    const cards = state.cards.filter(
      (card) => card.kind === "note" || entryIds.has(card.entryId),
    );
    const cardIds = new Set(cards.map((card) => card.id));
    return {
      cards,
      connections: state.connections.filter(
        (item) => item.fromCardId !== item.toCardId && cardIds.has(item.fromCardId) && cardIds.has(item.toCardId),
      ),
    };
  });
}
