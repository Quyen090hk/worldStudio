import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { indexedDbStateStorage } from "../../../shared/storage/database";
import type { MapConnection, MapLayer, MapMarker, MapScale, WorldMap } from "../types";

type MapStore = {
  maps: WorldMap[];
  activeMapId: string;
  layers: MapLayer[];
  markers: MapMarker[];
  connections: MapConnection[];
  setActiveMap: (id: string) => void;
  createMap: (name: string, scale: MapScale) => string;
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
};

/** 生成带指定前缀的唯一标识符。 */
function createId(prefix: string) {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? `${prefix}-${crypto.randomUUID()}`
    : `${prefix}-${Date.now()}`;
}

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
      setActiveMap: (activeMapId) => set({ activeMapId }),
      createMap: (name, scale) => {
        const id = createId("map");
        const layerId = createId("layer");
        set((state) => ({
          maps: [...state.maps, { id, name, scale, description: "", createdAt: new Date().toISOString() }],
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
        return {
          maps: remaining,
          activeMapId: state.activeMapId === id ? remaining[0].id : state.activeMapId,
          layers: state.layers.filter((layer) => layer.mapId !== id),
          markers: state.markers.filter((marker) => marker.mapId !== id),
          connections: state.connections.filter((connection) => connection.mapId !== id && !markerIds.has(connection.fromMarkerId) && !markerIds.has(connection.toMarkerId)),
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
      removeEntryReferences: (entryId) => set((state) => ({
        markers: state.markers.map((marker) =>
          marker.entryIds.includes(entryId)
            ? {
                ...marker,
                entryIds: marker.entryIds.filter((id) => id !== entryId),
              }
            : marker,
        ),
      })),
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
    }),
    {
      name: "world-studio.map.v2",
      version: 2,
      storage: createJSONStorage(() => indexedDbStateStorage),
    },
  ),
);
