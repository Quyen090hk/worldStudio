import { create } from "zustand";
import { persist, type PersistStorage } from "zustand/middleware";
import { mapPersistStorage } from "./normalizedMapStateStorage";
import type {
  GeneratedMapData,
  MapConnection,
  MapHistoricalSnapshot,
  MapLayer,
  MapMarker,
  MapScale,
  MapStateRecord,
  MapViewStyle,
  MapWarRecord,
  ProvinceStageState,
  WorldMap,
} from "../types";

export type MapStageBundle = {
  states: MapStateRecord[];
  provinces: Record<string, ProvinceStageState>;
  wars: MapWarRecord[];
};

type MapStore = {
  maps: WorldMap[];
  activeMapId: string;
  layers: MapLayer[];
  markers: MapMarker[];
  connections: MapConnection[];
  generatedMaps: Record<string, GeneratedMapData>;
  snapshots: MapHistoricalSnapshot[];
  activeSnapshotByMap: Record<string, string | null>;
  setActiveMap: (id: string) => void;
  createMap: (name: string, scale: MapScale, extra?: Partial<Pick<WorldMap, "kind" | "viewStyle" | "description">>) => string;
  updateMap: (id: string, patch: Partial<Omit<WorldMap, "id">>) => void;
  deleteMap: (id: string) => void;
  addLayer: (mapId: string, name: string) => string;
  updateLayer: (id: string, patch: Partial<Pick<MapLayer, "name" | "color">>) => void;
  deleteLayer: (id: string) => void;
  toggleLayer: (id: string) => void;
  moveLayer: (id: string, direction: -1 | 1) => void;
  addMarker: (marker: Omit<MapMarker, "id">) => string;
  updateMarker: (id: string, patch: Partial<Omit<MapMarker, "id">>) => void;
  deleteMarker: (id: string) => void;
  removeEntryReferences: (entryId: string) => void;
  addConnection: (connection: Omit<MapConnection, "id">) => string | null;
  deleteConnection: (id: string) => void;
  registerGeneratedMap: (mapId: string, data: GeneratedMapData, viewStyle?: MapViewStyle) => void;
  setActiveSnapshot: (mapId: string, snapshotId: string | null) => void;
  replaceStageBundle: (mapId: string, snapshotId: string | null, bundle: MapStageBundle) => void;
  updateStageProvince: (
    mapId: string,
    provinceId: string,
    patch: Partial<ProvinceStageState>,
    options?: { autoMarkWarzoneOnOwnerChange?: boolean },
  ) => { markedWarzone: boolean };
  upsertStageState: (mapId: string, stateInput: Omit<MapStateRecord, "id"> & { id?: string }) => string | null;
  deleteStageState: (mapId: string, stateId: string) => void;
  declareWar: (
    mapId: string,
    attackerStateId: string,
    defenderStateId: string,
    options?: { name?: string; notes?: string; autoMarkFrontline?: boolean },
  ) => { warId: string | null; markedProvinceIds: string[] };
  endWar: (mapId: string, warId: string, options?: { clearWarzones?: boolean }) => void;
  createSnapshot: (input: {
    mapId: string;
    title: string;
    year: number;
    summary?: string;
    timelineItemId?: string | null;
    previewDataUrl?: string | null;
  }) => string | null;
  updateSnapshot: (snapshotId: string, patch: Partial<Omit<MapHistoricalSnapshot, "id" | "mapId">>) => void;
  deleteSnapshot: (snapshotId: string) => void;
  clearTimelineBinding: (timelineItemId: string) => void;
};

/** 生成带指定前缀的唯一标识符。 */
function createId(prefix: string) {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? `${prefix}-${crypto.randomUUID()}`
    : `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

/** 深拷贝省份阶段状态映射表，避免基础态与历史快照共享可变引用。 */
function cloneProvinceStageMap(provinces: Record<string, ProvinceStageState>): Record<string, ProvinceStageState> {
  const result: Record<string, ProvinceStageState> = {};
  for (const [id, item] of Object.entries(provinces)) {
    result[id] = {
      ...item,
      linkedEntryIds: [...item.linkedEntryIds],
    };
  }
  return result;
}

/** 深拷贝国家列表，保持每个历史阶段的独立可编辑性。 */
function cloneStates(states: MapStateRecord[]): MapStateRecord[] {
  return states.map((item) => ({ ...item }));
}

/** 深拷贝战争记录列表。 */
function cloneWars(wars: MapWarRecord[]): MapWarRecord[] {
  return wars.map((item) => ({ ...item }));
}

/** 深拷贝完整地图阶段数据包（国家、省份状态、战争列表），用于不可变撤销快照。 */
export function cloneStageBundle(bundle: MapStageBundle): MapStageBundle {
  return {
    states: cloneStates(bundle.states),
    provinces: cloneProvinceStageMap(bundle.provinces),
    wars: cloneWars(bundle.wars),
  };
}

/** 根据当前激活快照解析地图正在编辑的阶段数据与写入目标。 */
export function resolveActiveStageBundle(
  state: Pick<MapStore, "generatedMaps" | "snapshots" | "activeSnapshotByMap">,
  mapId: string,
): { generated: GeneratedMapData | null; snapshot: MapHistoricalSnapshot | null; bundle: MapStageBundle | null } {
  const generated = state.generatedMaps[mapId] ?? null;
  if (!generated) return { generated: null, snapshot: null, bundle: null };
  const activeSnapshotId = state.activeSnapshotByMap[mapId] ?? null;
  const snapshot = activeSnapshotId
    ? state.snapshots.find((item) => item.id === activeSnapshotId && item.mapId === mapId) ?? null
    : null;
  if (snapshot) {
    return {
      generated,
      snapshot,
      bundle: {
        states: snapshot.states,
        provinces: snapshot.provinces,
        wars: snapshot.wars,
      },
    };
  }
  return {
    generated,
    snapshot: null,
    bundle: {
      states: generated.baseStates,
      provinces: generated.baseProvinces,
      wars: generated.baseWars,
    },
  };
}

/** 将更新后的阶段数据包写回当前激活快照或基础态。 */
function commitStageBundle(
  state: MapStore,
  mapId: string,
  snapshot: MapHistoricalSnapshot | null,
  nextBundle: MapStageBundle,
): Partial<MapStore> {
  if (snapshot) {
    const now = new Date().toISOString();
    return {
      snapshots: state.snapshots.map((item) =>
        item.id === snapshot.id
          ? {
              ...item,
              states: nextBundle.states,
              provinces: nextBundle.provinces,
              wars: nextBundle.wars,
              updatedAt: now,
            }
          : item,
      ),
    };
  }
  const generated = state.generatedMaps[mapId];
  if (!generated) return {};
  return {
    generatedMaps: {
      ...state.generatedMaps,
      [mapId]: {
        ...generated,
        baseStates: nextBundle.states,
        baseProvinces: nextBundle.provinces,
        baseWars: nextBundle.wars,
      },
    },
  };
}

/** 从省份状态和战争列表中移除已删除的词条引用。 */
function stripEntryFromStageBundle(bundle: MapStageBundle, entryId: string): MapStageBundle {
  let statesChanged = false;
  const nextStates = bundle.states.map((item) => {
    if (item.linkedEntryId !== entryId) return item;
    statesChanged = true;
    return { ...item, linkedEntryId: null };
  });
  let provincesChanged = false;
  const nextProvinces: Record<string, ProvinceStageState> = {};
  for (const [id, prov] of Object.entries(bundle.provinces)) {
    if (prov.linkedEntryIds.includes(entryId)) {
      provincesChanged = true;
      nextProvinces[id] = {
        ...prov,
        linkedEntryIds: prov.linkedEntryIds.filter((candidate) => candidate !== entryId),
      };
    } else {
      nextProvinces[id] = prov;
    }
  }
  if (!statesChanged && !provincesChanged) return bundle;
  return {
    ...bundle,
    states: statesChanged ? nextStates : bundle.states,
    provinces: provincesChanged ? nextProvinces : bundle.provinces,
  };
}

/** 持久化到 IndexedDB 的地图数据字段（迁移函数的返回形状）。 */
type PersistedMapState = Pick<MapStore, "maps" | "activeMapId" | "layers" | "markers" | "connections" | "generatedMaps" | "snapshots" | "activeSnapshotByMap">;

const mapId = "map-default";
const defaultLayerId = "layer-places";
const maps: WorldMap[] = [{ id: mapId, name: "World Map", scale: "World", description: "", createdAt: new Date().toISOString() }];
const layers: MapLayer[] = [
  { id: defaultLayerId, mapId, name: "Places", color: "#986e36", visible: true },
];

export const useMapStore = create<MapStore>()(
  persist(
    (set, get) => ({
      maps,
      activeMapId: mapId,
      layers,
      markers: [],
      connections: [],
      generatedMaps: {},
      snapshots: [],
      activeSnapshotByMap: {},
      setActiveMap: (activeMapId) => set({ activeMapId }),
      createMap: (name, scale, extra) => {
        const id = createId("map");
        const layerId = createId("layer");
        set((state) => ({
          maps: [
            ...state.maps,
            {
              id,
              name,
              scale,
              description: extra?.description ?? "",
              createdAt: new Date().toISOString(),
              ...(extra?.kind ? { kind: extra.kind } : {}),
              ...(extra?.viewStyle ? { viewStyle: extra.viewStyle } : {}),
            },
          ],
          layers: [...state.layers, { id: layerId, mapId: id, name: "Places", color: "#986e36", visible: true }],
          activeMapId: id,
        }));
        return id;
      },
      updateMap: (id, patch) => set((state) => ({ maps: state.maps.map((map) => map.id === id ? { ...map, ...patch } : map) })),
      deleteMap: (id) => set((state) => {
        if (state.maps.length === 1) return state;
        const remaining = state.maps.filter((map) => map.id !== id);
        const markerIds = new Set(state.markers.filter((marker) => marker.mapId === id).map((marker) => marker.id));
        const nextGeneratedMaps = { ...state.generatedMaps };
        delete nextGeneratedMaps[id];
        const nextActiveSnapshotByMap = { ...state.activeSnapshotByMap };
        delete nextActiveSnapshotByMap[id];
        return {
          maps: remaining,
          activeMapId: state.activeMapId === id ? remaining[0].id : state.activeMapId,
          layers: state.layers.filter((layer) => layer.mapId !== id),
          markers: state.markers.filter((marker) => marker.mapId !== id),
          connections: state.connections.filter((connection) => connection.mapId !== id && !markerIds.has(connection.fromMarkerId) && !markerIds.has(connection.toMarkerId)),
          generatedMaps: nextGeneratedMaps,
          snapshots: state.snapshots.filter((snapshot) => snapshot.mapId !== id),
          activeSnapshotByMap: nextActiveSnapshotByMap,
        };
      }),
      addLayer: (mapId, name) => {
        const id = createId("layer");
        set((state) => ({ layers: [...state.layers, { id, mapId, name, color: "#627554", visible: true }] }));
        return id;
      },
      updateLayer: (id, patch) => set((state) => ({
        layers: state.layers.map((layer) => {
          if (layer.id !== id) return layer;
          const nextName = patch.name !== undefined ? patch.name.trim() || layer.name : layer.name;
          return { ...layer, ...patch, name: nextName };
        }),
      })),
      deleteLayer: (id) => set((state) => {
        const target = state.layers.find((layer) => layer.id === id);
        if (!target) return state;
        const siblings = state.layers.filter((layer) => layer.mapId === target.mapId && layer.id !== id);
        if (siblings.length === 0) return state;
        const fallbackId = siblings[0].id;
        return {
          layers: state.layers.filter((layer) => layer.id !== id),
          markers: state.markers.map((marker) =>
            marker.mapId === target.mapId && marker.layerId === id
              ? { ...marker, layerId: fallbackId }
              : marker,
          ),
        };
      }),
      toggleLayer: (id) => set((state) => ({ layers: state.layers.map((layer) => layer.id === id ? { ...layer, visible: !layer.visible } : layer) })),
      moveLayer: (id, direction) => set((state) => {
        const index = state.layers.findIndex((layer) => layer.id === id);
        if (index < 0) return state;
        const mapId = state.layers[index].mapId;
        let targetIndex = index + direction;
        while (targetIndex >= 0 && targetIndex < state.layers.length && state.layers[targetIndex].mapId !== mapId) {
          targetIndex += direction;
        }
        if (targetIndex < 0 || targetIndex >= state.layers.length) return state;
        const layers = [...state.layers];
        [layers[index], layers[targetIndex]] = [layers[targetIndex], layers[index]];
        return { layers };
      }),
      addMarker: (marker) => {
        const id = createId("marker");
        set((state) => ({ markers: [...state.markers, { ...marker, id }] }));
        return id;
      },
      updateMarker: (id, patch) => set((state) => ({ markers: state.markers.map((marker) => marker.id === id ? { ...marker, ...patch } : marker) })),
      deleteMarker: (id) => set((state) => ({ markers: state.markers.filter((marker) => marker.id !== id), connections: state.connections.filter((connection) => connection.fromMarkerId !== id && connection.toMarkerId !== id) })),
      removeEntryReferences: (entryId) => set((state) => {
        const nextGeneratedMaps: Record<string, GeneratedMapData> = {};
        for (const [id, data] of Object.entries(state.generatedMaps)) {
          const cleaned = stripEntryFromStageBundle(
            { states: data.baseStates, provinces: data.baseProvinces, wars: data.baseWars },
            entryId,
          );
          nextGeneratedMaps[id] = {
            ...data,
            baseStates: cleaned.states,
            baseProvinces: cleaned.provinces,
          };
        }
        return {
          markers: state.markers.map((marker) =>
            marker.entryIds.includes(entryId)
              ? {
                  ...marker,
                  entryIds: marker.entryIds.filter((id) => id !== entryId),
                }
              : marker,
          ),
          generatedMaps: nextGeneratedMaps,
          snapshots: state.snapshots.map((snapshot) => {
            const cleaned = stripEntryFromStageBundle(
              { states: snapshot.states, provinces: snapshot.provinces, wars: snapshot.wars },
              entryId,
            );
            return {
              ...snapshot,
              states: cleaned.states,
              provinces: cleaned.provinces,
            };
          }),
        };
      }),
      addConnection: (connection) => {
        const { markers, connections } = get();
        if (connection.fromMarkerId === connection.toMarkerId) return null;
        const from = markers.find((marker) => marker.id === connection.fromMarkerId);
        const to = markers.find((marker) => marker.id === connection.toMarkerId);
        if (!from || !to || from.mapId !== connection.mapId || to.mapId !== connection.mapId) return null;
        if (connections.some((existing) => existing.mapId === connection.mapId && existing.type === connection.type && (
          existing.fromMarkerId === connection.fromMarkerId && existing.toMarkerId === connection.toMarkerId ||
          existing.fromMarkerId === connection.toMarkerId && existing.toMarkerId === connection.fromMarkerId
        ))) return null;
        const id = createId("connection");
        set((state) => ({ connections: [...state.connections, { ...connection, id }] }));
        return id;
      },
      deleteConnection: (id) => set((state) => ({ connections: state.connections.filter((connection) => connection.id !== id) })),
      registerGeneratedMap: (targetMapId, data, viewStyle = "hybrid") => set((state) => ({
        maps: state.maps.map((map) =>
          map.id === targetMapId
            ? { ...map, kind: "generated", viewStyle: map.viewStyle ?? viewStyle }
            : map,
        ),
        generatedMaps: {
          ...state.generatedMaps,
          [targetMapId]: data,
        },
        activeSnapshotByMap: {
          ...state.activeSnapshotByMap,
          [targetMapId]: null,
        },
      })),
      setActiveSnapshot: (targetMapId, snapshotId) => set((state) => ({
        activeSnapshotByMap: {
          ...state.activeSnapshotByMap,
          [targetMapId]: snapshotId,
        },
      })),
      replaceStageBundle: (targetMapId, snapshotId, bundle) => set((state) => {
        const cloned = cloneStageBundle(bundle);
        if (snapshotId !== null) {
          const snapshot = state.snapshots.find((item) => item.id === snapshotId && item.mapId === targetMapId) ?? null;
          if (!snapshot) return {};
          return commitStageBundle(state, targetMapId, snapshot, cloned);
        }
        return commitStageBundle(state, targetMapId, null, cloned);
      }),
      updateStageProvince: (targetMapId, provinceId, patch, options) => {
        const state = get();
        const { snapshot, bundle } = resolveActiveStageBundle(state, targetMapId);
        if (!bundle) return { markedWarzone: false };
        const current = bundle.provinces[provinceId];
        if (!current) return { markedWarzone: false };

        let nextPatch = { ...patch };
        let nextWars = bundle.wars;
        let markedWarzone = false;

        if (
          options?.autoMarkWarzoneOnOwnerChange &&
          patch.ownerStateId !== undefined &&
          patch.ownerStateId !== current.ownerStateId &&
          current.ownerStateId !== null &&
          patch.ownerStateId !== null &&
          patch.status === undefined
        ) {
          markedWarzone = true;
          nextPatch = {
            ...nextPatch,
            status: "warzone",
            contestedWithStateId: patch.contestedWithStateId ?? current.ownerStateId,
          };
          const attackerId = patch.ownerStateId;
          const defenderId = current.ownerStateId;
          const hasWar = nextWars.some(
            (war) =>
              war.active &&
              ((war.attackerStateId === attackerId && war.defenderStateId === defenderId) ||
                (war.attackerStateId === defenderId && war.defenderStateId === attackerId)),
          );
          if (!hasWar) {
            const attackerName = bundle.states.find((s) => s.id === attackerId)?.name ?? attackerId;
            const defenderName = bundle.states.find((s) => s.id === defenderId)?.name ?? defenderId;
            nextWars = [
              ...nextWars,
              {
                id: createId("war"),
                name: `${attackerName} – ${defenderName}`,
                attackerStateId: attackerId,
                defenderStateId: defenderId,
                active: true,
                notes: "",
              },
            ];
          }
        }

        const updatedProvince: ProvinceStageState = {
          ...current,
          ...nextPatch,
          linkedEntryIds: nextPatch.linkedEntryIds ?? current.linkedEntryIds,
        };
        const nextBundle: MapStageBundle = {
          states: bundle.states,
          provinces: {
            ...bundle.provinces,
            [provinceId]: updatedProvince,
          },
          wars: nextWars,
        };
        set((latest) => commitStageBundle(latest, targetMapId, snapshot, nextBundle));
        return { markedWarzone };
      },
      upsertStageState: (targetMapId, stateInput) => {
        const state = get();
        const { snapshot, bundle } = resolveActiveStageBundle(state, targetMapId);
        if (!bundle) return null;
        const id = stateInput.id ?? createId("state");
        const exists = bundle.states.some((item) => item.id === id);
        const record: MapStateRecord = {
          id,
          name: stateInput.name.trim() || "New Realm",
          color: stateInput.color,
          capitalProvinceId: stateInput.capitalProvinceId,
          description: stateInput.description,
          linkedEntryId: stateInput.linkedEntryId,
        };
        const nextStates = exists
          ? bundle.states.map((item) => (item.id === id ? record : item))
          : [...bundle.states, record];
        set((latest) =>
          commitStageBundle(latest, targetMapId, snapshot, {
            ...bundle,
            states: nextStates,
          }),
        );
        return id;
      },
      deleteStageState: (targetMapId, stateId) => {
        const state = get();
        const { snapshot, bundle } = resolveActiveStageBundle(state, targetMapId);
        if (!bundle) return;
        const nextProvinces: Record<string, ProvinceStageState> = {};
        for (const [id, prov] of Object.entries(bundle.provinces)) {
          nextProvinces[id] = {
            ...prov,
            ownerStateId: prov.ownerStateId === stateId ? null : prov.ownerStateId,
            contestedWithStateId: prov.contestedWithStateId === stateId ? null : prov.contestedWithStateId,
          };
        }
        set((latest) =>
          commitStageBundle(latest, targetMapId, snapshot, {
            states: bundle.states.filter((item) => item.id !== stateId),
            provinces: nextProvinces,
            wars: bundle.wars.filter(
              (war) => war.attackerStateId !== stateId && war.defenderStateId !== stateId,
            ),
          }),
        );
      },
      declareWar: (targetMapId, attackerStateId, defenderStateId, options) => {
        if (!attackerStateId || !defenderStateId || attackerStateId === defenderStateId) {
          return { warId: null, markedProvinceIds: [] };
        }
        const state = get();
        const { generated, snapshot, bundle } = resolveActiveStageBundle(state, targetMapId);
        if (!generated || !bundle) return { warId: null, markedProvinceIds: [] };

        const attackerName = bundle.states.find((item) => item.id === attackerStateId)?.name ?? attackerStateId;
        const defenderName = bundle.states.find((item) => item.id === defenderStateId)?.name ?? defenderStateId;

        const existingWar = bundle.wars.find(
          (war) =>
            (war.attackerStateId === attackerStateId && war.defenderStateId === defenderStateId) ||
            (war.attackerStateId === defenderStateId && war.defenderStateId === attackerStateId),
        );
        const warId = existingWar?.id ?? createId("war");
        const nextWars = existingWar
          ? bundle.wars.map((war) =>
              war.id === existingWar.id
                ? {
                    ...war,
                    active: true,
                    name: options?.name?.trim() || war.name,
                    notes: options?.notes ?? war.notes,
                  }
                : war,
            )
          : [
              ...bundle.wars,
              {
                id: warId,
                name: options?.name?.trim() || `${attackerName} – ${defenderName}`,
                attackerStateId,
                defenderStateId,
                active: true,
                notes: options?.notes ?? "",
              },
            ];

        const markedProvinceIds: string[] = [];
        const nextProvinces = cloneProvinceStageMap(bundle.provinces);
        if (options?.autoMarkFrontline !== false) {
          for (const geom of generated.provinces) {
            const stage = nextProvinces[geom.id];
            if (!stage) continue;
            if (stage.ownerStateId !== attackerStateId && stage.ownerStateId !== defenderStateId) {
              continue;
            }
            const enemyId = stage.ownerStateId === attackerStateId ? defenderStateId : attackerStateId;
            const touchesEnemy = geom.neighbors.some((neighborId) => nextProvinces[neighborId]?.ownerStateId === enemyId);
            if (touchesEnemy) {
              nextProvinces[geom.id] = {
                ...stage,
                status: "warzone",
                contestedWithStateId: enemyId,
              };
              markedProvinceIds.push(geom.id);
            }
          }
        }

        set((latest) =>
          commitStageBundle(latest, targetMapId, snapshot, {
            states: bundle.states,
            provinces: nextProvinces,
            wars: nextWars,
          }),
        );
        return { warId, markedProvinceIds };
      },
      endWar: (targetMapId, warId, options) => {
        const state = get();
        const { snapshot, bundle } = resolveActiveStageBundle(state, targetMapId);
        if (!bundle) return;
        const targetWar = bundle.wars.find((war) => war.id === warId);
        if (!targetWar) return;
        const nextWars = bundle.wars.map((war) => (war.id === warId ? { ...war, active: false } : war));
        const nextProvinces = cloneProvinceStageMap(bundle.provinces);
        if (options?.clearWarzones !== false) {
          const sides = new Set([targetWar.attackerStateId, targetWar.defenderStateId]);
          for (const [id, prov] of Object.entries(nextProvinces)) {
            const contestedMatch =
              prov.ownerStateId &&
              sides.has(prov.ownerStateId) &&
              (!prov.contestedWithStateId || sides.has(prov.contestedWithStateId));
            if ((prov.status === "warzone" || prov.status === "besieged") && contestedMatch) {
              nextProvinces[id] = {
                ...prov,
                status: "peace",
                contestedWithStateId: null,
              };
            }
          }
        }
        set((latest) =>
          commitStageBundle(latest, targetMapId, snapshot, {
            states: bundle.states,
            provinces: nextProvinces,
            wars: nextWars,
          }),
        );
      },
      createSnapshot: ({ mapId: targetMapId, title, year, summary = "", timelineItemId = null, previewDataUrl = null }) => {
        const state = get();
        const { bundle } = resolveActiveStageBundle(state, targetMapId);
        if (!bundle) return null;
        const id = createId("snapshot");
        const snapshotRecord: MapHistoricalSnapshot = {
          id,
          mapId: targetMapId,
          timelineItemId,
          year,
          title: title.trim() || `Snapshot ${year}`,
          summary,
          states: cloneStates(bundle.states),
          provinces: cloneProvinceStageMap(bundle.provinces),
          wars: cloneWars(bundle.wars),
          previewDataUrl,
          updatedAt: new Date().toISOString(),
        };
        set((latest) => ({
          snapshots: [...latest.snapshots, snapshotRecord],
          activeSnapshotByMap: {
            ...latest.activeSnapshotByMap,
            [targetMapId]: id,
          },
        }));
        return id;
      },
      updateSnapshot: (snapshotId, patch) => set((state) => ({
        snapshots: state.snapshots.map((item) =>
          item.id === snapshotId
            ? { ...item, ...patch, updatedAt: new Date().toISOString() }
            : item,
        ),
      })),
      deleteSnapshot: (snapshotId) => set((state) => {
        const target = state.snapshots.find((item) => item.id === snapshotId);
        if (!target) return state;
        const nextActiveSnapshotByMap = { ...state.activeSnapshotByMap };
        if (nextActiveSnapshotByMap[target.mapId] === snapshotId) {
          nextActiveSnapshotByMap[target.mapId] = null;
        }
        return {
          snapshots: state.snapshots.filter((item) => item.id !== snapshotId),
          activeSnapshotByMap: nextActiveSnapshotByMap,
        };
      }),
      clearTimelineBinding: (timelineItemId) => set((state) => ({
        snapshots: state.snapshots.map((item) =>
          item.timelineItemId === timelineItemId ? { ...item, timelineItemId: null } : item,
        ),
      })),
    }),
    {
      name: "world-studio.map.v2",
      version: 3,
      storage: mapPersistStorage as unknown as PersistStorage<PersistedMapState>,
      migrate: (persisted) => {
        const state = persisted && typeof persisted === "object"
          ? persisted as Partial<MapStore>
          : {};
        return {
          maps: Array.isArray(state.maps) && state.maps.length > 0 ? state.maps : maps,
          activeMapId: typeof state.activeMapId === "string" && state.activeMapId ? state.activeMapId : mapId,
          layers: Array.isArray(state.layers) && state.layers.length > 0 ? state.layers : layers,
          markers: Array.isArray(state.markers) ? state.markers : [],
          connections: Array.isArray(state.connections) ? state.connections : [],
          generatedMaps: state.generatedMaps && typeof state.generatedMaps === "object" ? state.generatedMaps : {},
          snapshots: Array.isArray(state.snapshots) ? state.snapshots : [],
          activeSnapshotByMap:
            state.activeSnapshotByMap && typeof state.activeSnapshotByMap === "object"
              ? state.activeSnapshotByMap
              : {},
        };
      },
    },
  ),
);
