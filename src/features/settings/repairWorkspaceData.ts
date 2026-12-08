import { useCanvasStore } from "../canvas/stores/useCanvasStore";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { useMapStore } from "../map/stores/useMapStore";
import type { GeneratedMapData, MapStateRecord, ProvinceStageState } from "../map/types";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";

/** 清理国家与省份状态映射中已不存在的词条引用。 */
function cleanStageEntryRefs(
  states: MapStateRecord[],
  provinces: Record<string, ProvinceStageState>,
  entryIds: Set<string>,
) {
  const nextStates = states.map((s) =>
    s.linkedEntryId && !entryIds.has(s.linkedEntryId) ? { ...s, linkedEntryId: null } : s,
  );
  const nextProvinces: Record<string, ProvinceStageState> = {};
  for (const [pid, prov] of Object.entries(provinces)) {
    nextProvinces[pid] = {
      ...prov,
      linkedEntryIds: prov.linkedEntryIds.filter((id) => entryIds.has(id)),
    };
  }
  return { states: nextStates, provinces: nextProvinces };
}

/** 清理关系、时间线、地图（含生成地图与历史快照）和白板中的悬空引用并修复当前活跃地图 ID。 */
export function repairWorkspaceData() {
  const entryIds = new Set(useEntryStore.getState().entries.map((entry) => entry.id));

  useRelationshipStore.setState((state) => ({
    relationships: state.relationships.filter(
      (item) => entryIds.has(item.sourceEntryId) && entryIds.has(item.targetEntryId),
    ),
  }));

  const mapStatePre = useMapStore.getState();
  const mapIds = new Set(mapStatePre.maps.map((map) => map.id));
  const validSnapshotIds = new Set(
    mapStatePre.snapshots.filter((s) => mapIds.has(s.mapId)).map((s) => s.id),
  );

  useTimelineStore.setState((state) => ({
    items: state.items
      .filter((item) => item.entryId === null || entryIds.has(item.entryId))
      .map((item) => ({
        ...item,
        ...(item.mapId && !mapIds.has(item.mapId) ? { mapId: null } : {}),
        ...(item.mapSnapshotId && !validSnapshotIds.has(item.mapSnapshotId) ? { mapSnapshotId: null } : {}),
      })),
  }));

  const validTimelineIds = new Set(useTimelineStore.getState().items.map((item) => item.id));

  useMapStore.setState((state) => {
    const layers = state.layers.filter((layer) => mapIds.has(layer.mapId));
    const layersById = new Map(layers.map((layer) => [layer.id, layer]));
    const markers = state.markers
      .filter((marker) => mapIds.has(marker.mapId) && layersById.get(marker.layerId)?.mapId === marker.mapId)
      .map((marker) => ({
        ...marker,
        entryIds: marker.entryIds.filter((id) => entryIds.has(id)),
      }));
    const markersById = new Map(markers.map((marker) => [marker.id, marker]));

    const generatedMaps: Record<string, GeneratedMapData> = {};
    for (const [mapId, gen] of Object.entries(state.generatedMaps)) {
      if (!mapIds.has(mapId)) continue;
      const cleaned = cleanStageEntryRefs(gen.baseStates, gen.baseProvinces, entryIds);
      generatedMaps[mapId] = {
        ...gen,
        baseStates: cleaned.states,
        baseProvinces: cleaned.provinces,
      };
    }

    const snapshots = state.snapshots
      .filter((snap) => mapIds.has(snap.mapId))
      .map((snap) => {
        const cleaned = cleanStageEntryRefs(snap.states, snap.provinces, entryIds);
        return {
          ...snap,
          timelineItemId: snap.timelineItemId && validTimelineIds.has(snap.timelineItemId) ? snap.timelineItemId : null,
          states: cleaned.states,
          provinces: cleaned.provinces,
        };
      });
    const repairedSnapIds = new Set(snapshots.map((s) => s.id));
    const activeSnapshotByMap: Record<string, string | null> = {};
    for (const [mapId, snapId] of Object.entries(state.activeSnapshotByMap)) {
      if (!mapIds.has(mapId)) continue;
      activeSnapshotByMap[mapId] = snapId && repairedSnapIds.has(snapId) ? snapId : null;
    }

    return {
      layers,
      markers,
      connections: state.connections.filter(
        (item) =>
          mapIds.has(item.mapId) &&
          markersById.get(item.fromMarkerId)?.mapId === item.mapId &&
          markersById.get(item.toMarkerId)?.mapId === item.mapId,
      ),
      generatedMaps,
      snapshots,
      activeSnapshotByMap,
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
