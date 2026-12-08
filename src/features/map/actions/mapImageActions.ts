import { useWorldRegistryStore } from "../../world/stores/useWorldRegistryStore";
import { isMapImageReferencedByStoredWorld } from "../../world/worldResourceReferences";
import { isWorldWorkspaceTransitioning, withWorldWorkspaceOperation } from "../../world/workspaceActivity";
import { waitForIndexedDbStateWrites } from "../../../shared/storage/database";
import { useTimelineStore } from "../../timeline/stores/useTimelineStore";
import { useMapStore } from "../stores/useMapStore";
import { loadMapImage, removeMapImage, saveMapImage } from "../utils/mapImageStorage";

// A cancelled write must finish restoring its image before another map operation
// reads that image. This also covers leaving and reopening the map page.
let pendingOperation: Promise<unknown> = Promise.resolve();

/** 将地图图片操作串行加入队列，确保取消写入的恢复完成后再执行后续操作。 */
function enqueue<T>(operation: () => Promise<T>) {
  const pending = pendingOperation.then(operation);
  pendingOperation = pending.catch(() => undefined);
  return pending;
}

/** 生成地图归属校验函数，在世界切换、取消信号或地图被移除时中止操作。 */
function mapOwner(mapId: string, signal?: AbortSignal) {
  const worldId = useWorldRegistryStore.getState().activeWorldId;
  const map = useMapStore.getState().maps.find((item) => item.id === mapId);
  return () => {
    if (!map || signal?.aborted || isWorldWorkspaceTransitioning() ||
      useWorldRegistryStore.getState().activeWorldId !== worldId ||
      !useMapStore.getState().maps.includes(map)) {
      throw new DOMException("Map operation cancelled", "AbortError");
    }
    return worldId;
  };
}

/** 将地图及其图层、标记、连线、生成数据和快照引用从旧地图 ID 重映射到新地图 ID。 */
function remapMapReferences(fromId: string, toId: string) {
  useMapStore.setState((state) => {
    const nextGeneratedMaps = { ...state.generatedMaps };
    if (nextGeneratedMaps[fromId]) {
      nextGeneratedMaps[toId] = nextGeneratedMaps[fromId];
      delete nextGeneratedMaps[fromId];
    }
    const nextActiveSnapshotByMap = { ...state.activeSnapshotByMap };
    if (fromId in nextActiveSnapshotByMap) {
      nextActiveSnapshotByMap[toId] = nextActiveSnapshotByMap[fromId];
      delete nextActiveSnapshotByMap[fromId];
    }
    return {
      maps: state.maps.map((map) => map.id === fromId ? { ...map, id: toId } : map),
      activeMapId: state.activeMapId === fromId ? toId : state.activeMapId,
      layers: state.layers.map((layer) => layer.mapId === fromId ? { ...layer, mapId: toId } : layer),
      markers: state.markers.map((marker) => marker.mapId === fromId ? { ...marker, mapId: toId } : marker),
      connections: state.connections.map((connection) => connection.mapId === fromId ? { ...connection, mapId: toId } : connection),
      generatedMaps: nextGeneratedMaps,
      snapshots: state.snapshots.map((snapshot) => snapshot.mapId === fromId ? { ...snapshot, mapId: toId } : snapshot),
      activeSnapshotByMap: nextActiveSnapshotByMap,
    };
  });
  useTimelineStore.setState((state) => ({
    items: state.items.map((item) => item.mapId === fromId ? { ...item, mapId: toId } : item),
  }));
}

/** 在持久化失败回滚时，将本次被删除的记录按原索引位置恢复到当前列表。 */
function restoreRemoved<T extends { id: string }>(current: T[], before: T[], after: T[]) {
  const retained = new Set(after.map((record) => record.id));
  const currentIds = new Set(current.map((record) => record.id));
  const restored = [...current];
  before.forEach((record, index) => {
    if (!retained.has(record.id) && !currentIds.has(record.id)) {
      restored.splice(Math.min(index, restored.length), 0, record);
    }
  });
  return restored;
}

/** 替换指定地图的底图图片，并在写盘失败时回滚图片资源与地图引用。 */
export async function replaceMapImage(mapId: string, image: Blob, signal?: AbortSignal) {
  const assertOwner = mapOwner(mapId, signal);
  const worldId = assertOwner();
  return enqueue(async () => {
    assertOwner();
    const shared = await isMapImageReferencedByStoredWorld(mapId, worldId);
    assertOwner();
    const targetId = shared
      ? `map-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`
      : mapId;
    const previousImage = shared ? null : await loadMapImage(mapId);
    assertOwner();
    let discardPreparedImage = true;
    let imageRestored = false;
    try {
      await saveMapImage(targetId, image);
      assertOwner();
      return await withWorldWorkspaceOperation(async () => {
        assertOwner();
        if (shared) {
          discardPreparedImage = false;
          remapMapReferences(mapId, targetId);
        }
        try {
          await waitForIndexedDbStateWrites();
          return targetId;
        } catch (error) {
          if (!shared) {
            if (previousImage) await saveMapImage(targetId, previousImage);
            else await removeMapImage(targetId);
            imageRestored = true;
          }
          if (shared && worldId === useWorldRegistryStore.getState().activeWorldId) {
            const state = useMapStore.getState();
            // The new ID belongs to this upload. Reverse only that ID change,
            // keeping edits and new dependent records made during persistence.
            if (!state.maps.some((map) => map.id === mapId)) remapMapReferences(targetId, mapId);
            try {
              await waitForIndexedDbStateWrites();
              discardPreparedImage = !useMapStore.getState().maps.some((map) => map.id === targetId);
            } catch {
              // A failed rollback may leave persisted metadata using the new
              // image. Keep the binary until a later successful cleanup.
            }
          }
          throw error;
        }
      });
    } catch (error) {
      if (!imageRestored) {
        if (previousImage) await saveMapImage(targetId, previousImage);
        else if (discardPreparedImage) await removeMapImage(targetId);
      }
      throw error;
    }
  });
}

/** 删除地图及其关联图片，若持久化失败则恢复图片与状态。 */
export async function deleteMapWithImage(mapId: string, signal?: AbortSignal) {
  const assertOwner = mapOwner(mapId, signal);
  const worldId = assertOwner();
  return enqueue(async () => {
    assertOwner();
    if (useMapStore.getState().maps.length <= 1) return false;
    const shared = await isMapImageReferencedByStoredWorld(mapId, worldId);
    assertOwner();
    const previousImage = shared ? null : await loadMapImage(mapId);
    assertOwner();
    let removed = false;
    try {
      if (!shared) {
        await removeMapImage(mapId);
        removed = true;
        assertOwner();
      }
      return await withWorldWorkspaceOperation(async () => {
        assertOwner();
        if (useMapStore.getState().maps.length <= 1) {
          throw new DOMException("Map operation cancelled", "AbortError");
        }
        const before = useMapStore.getState();
        const beforeTimelineItems = useTimelineStore.getState().items;
        before.deleteMap(mapId);
        useTimelineStore.getState().clearMapReferences(mapId);
        const after = useMapStore.getState();
        try {
          await waitForIndexedDbStateWrites();
          return true;
        } catch (error) {
          // Restore the binary before releasing the workspace operation lock:
          // a queued world switch must never snapshot a half-restored map.
          try {
            if (removed && previousImage) {
              await saveMapImage(mapId, previousImage);
              removed = false;
            }
          } finally {
            if (worldId === useWorldRegistryStore.getState().activeWorldId) {
              useMapStore.setState((state) => ({
                maps: restoreRemoved(state.maps, before.maps, after.maps),
                layers: restoreRemoved(state.layers, before.layers, after.layers),
                markers: restoreRemoved(state.markers, before.markers, after.markers),
                connections: restoreRemoved(state.connections, before.connections, after.connections),
                generatedMaps: {
                  ...state.generatedMaps,
                  ...(before.generatedMaps[mapId] ? { [mapId]: before.generatedMaps[mapId] } : {}),
                },
                snapshots: restoreRemoved(state.snapshots, before.snapshots, after.snapshots),
                activeSnapshotByMap: {
                  ...state.activeSnapshotByMap,
                  ...(mapId in before.activeSnapshotByMap ? { [mapId]: before.activeSnapshotByMap[mapId] } : {}),
                },
                activeMapId: state.activeMapId === after.activeMapId ? before.activeMapId : state.activeMapId,
              }));
              useTimelineStore.setState({ items: beforeTimelineItems });
              await waitForIndexedDbStateWrites().catch(() => undefined);
            }
          }
          throw error;
        }
      });
    } catch (error) {
      if (removed && previousImage) await saveMapImage(mapId, previousImage);
      throw error;
    }
  });
}
