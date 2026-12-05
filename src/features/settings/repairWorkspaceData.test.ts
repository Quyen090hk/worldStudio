import { expect, it } from "vitest";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import { useMapStore } from "../map/stores/useMapStore";
import { useCanvasStore } from "../canvas/stores/useCanvasStore";
import { scanWorkspaceHealth, type DataHealthSnapshot } from "./dataHealth";
import { repairWorkspaceData } from "./repairWorkspaceData";

function currentData(): DataHealthSnapshot {
  const map = useMapStore.getState();
  const canvas = useCanvasStore.getState();
  return {
    entries: useEntryStore.getState().entries,
    relationships: useRelationshipStore.getState().relationships,
    timelineItems: useTimelineStore.getState().items,
    maps: map.maps, activeMapId: map.activeMapId, layers: map.layers, markers: map.markers,
    mapConnections: map.connections, canvasCards: canvas.cards, canvasConnections: canvas.connections,
  };
}

it("detects and repairs cross-map references, orphaned layers and dependent canvas connections", async () => {
  await Promise.all([useEntryStore, useRelationshipStore, useTimelineStore, useMapStore, useCanvasStore].map((store) => store.persist.rehydrate()));
  useEntryStore.setState({ entries: [] });
  useRelationshipStore.setState({ relationships: [] });
  useTimelineStore.setState({ items: [] });
  const marker = { title: "Place", description: "", entryIds: [], category: "Custom" as const, x: 10, y: 10, color: "#000", size: "Small" as const, startYear: null, endYear: null };
  useMapStore.setState({
    maps: ["map-a", "map-b"].map((id) => ({ id, name: id, scale: "World", description: "", createdAt: "" })),
    activeMapId: "map-a",
    layers: ["a", "b", "removed"].map((id) => ({ id: `layer-${id}`, mapId: `map-${id}`, name: id, color: "#000", visible: true })),
    markers: [
      { ...marker, id: "marker-a", mapId: "map-a", layerId: "layer-a" },
      { ...marker, id: "marker-a2", mapId: "map-a", layerId: "layer-a" },
      { ...marker, id: "marker-b", mapId: "map-b", layerId: "layer-b" },
      { ...marker, id: "wrong-layer", mapId: "map-a", layerId: "layer-b" },
    ],
    connections: [
      { id: "valid", mapId: "map-a", fromMarkerId: "marker-a", toMarkerId: "marker-a2", type: "Road", label: "", color: "#000", dashed: false },
      { id: "cross-map", mapId: "map-a", fromMarkerId: "marker-a", toMarkerId: "marker-b", type: "Road", label: "", color: "#000", dashed: false },
      { id: "invalid-marker", mapId: "map-a", fromMarkerId: "marker-a", toMarkerId: "wrong-layer", type: "Road", label: "", color: "#000", dashed: false },
    ],
  });
  useCanvasStore.setState({
    cards: [
      { id: "note", kind: "note", title: "Keep", body: "Keep prose", x: 0, y: 0, color: "slate", createdAt: "", updatedAt: "" },
      { id: "orphan", kind: "entry", entryId: "missing", x: 0, y: 0, color: "slate", createdAt: "", updatedAt: "" },
    ],
    connections: [
      { id: "loop", fromCardId: "note", toCardId: "note", createdAt: "" },
      { id: "dependent", fromCardId: "note", toCardId: "orphan", createdAt: "" },
    ],
  });

  expect(scanWorkspaceHealth(currentData())).toMatchObject({
    mapLayers: 1, mapMarkers: 1, mapConnections: 2, canvasCards: 1, canvasConnections: 2, total: 7,
  });
  repairWorkspaceData();
  expect(scanWorkspaceHealth(currentData()).total).toBe(0);
  expect(useMapStore.getState().layers).toHaveLength(2);
  expect(useMapStore.getState().markers.map((item) => item.id)).toEqual(["marker-a", "marker-a2", "marker-b"]);
  expect(useMapStore.getState().connections.map((item) => item.id)).toEqual(["valid"]);
  expect(useCanvasStore.getState().cards).toMatchObject([{ id: "note", body: "Keep prose" }]);
  expect(useCanvasStore.getState().connections).toEqual([]);
});
