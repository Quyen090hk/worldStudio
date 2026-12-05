import { afterEach, describe, expect, it } from "vitest";

import { useMapStore } from "./useMapStore";

afterEach(() => {
  useMapStore.setState({ layers: [], markers: [] });
});

describe("map layer ordering", () => {
  it("moves layers only within the same map", () => {
    useMapStore.setState({
      layers: [
        { id: "a", mapId: "map-1", name: "A", color: "#000", visible: true },
        { id: "b", mapId: "map-1", name: "B", color: "#111", visible: true },
        { id: "c", mapId: "map-2", name: "C", color: "#222", visible: true },
      ],
    });
    useMapStore.getState().moveLayer("b", -1);
    expect(useMapStore.getState().layers.map((layer) => layer.id)).toEqual(["b", "a", "c"]);
    useMapStore.getState().moveLayer("a", 1);
    expect(useMapStore.getState().layers.map((layer) => layer.id)).toEqual(["b", "a", "c"]);
  });

  it("reorders a map's layers after another map's layers were added in between", () => {
    useMapStore.setState({
      layers: [
        { id: "a", mapId: "map-1", name: "A", color: "#000", visible: true },
        { id: "other", mapId: "map-2", name: "Other", color: "#111", visible: true },
        { id: "b", mapId: "map-1", name: "B", color: "#222", visible: true },
      ],
    });
    useMapStore.getState().moveLayer("b", -1);
    expect(useMapStore.getState().layers.map((layer) => layer.id)).toEqual(["b", "other", "a"]);
    useMapStore.getState().moveLayer("b", 1);
    expect(useMapStore.getState().layers.map((layer) => layer.id)).toEqual(["a", "other", "b"]);
    useMapStore.getState().moveLayer("other", 1);
    expect(useMapStore.getState().layers.map((layer) => layer.id)).toEqual(["a", "other", "b"]);
  });
});

describe("map layer updates and deletion", () => {
  it("renames and recolors a layer without altering blank names", () => {
    useMapStore.setState({
      layers: [{ id: "a", mapId: "map-1", name: "Places", color: "#986e36", visible: true }],
    });
    useMapStore.getState().updateLayer("a", { name: "  Cities  ", color: "#3b5b8c" });
    expect(useMapStore.getState().layers[0]).toMatchObject({ name: "Cities", color: "#3b5b8c" });
    useMapStore.getState().updateLayer("a", { name: "   " });
    expect(useMapStore.getState().layers[0]?.name).toBe("Cities");
  });

  it("deletes a layer, migrates its markers to the first remaining layer, and keeps the last layer", () => {
    useMapStore.setState({
      layers: [
        { id: "a", mapId: "map-1", name: "A", color: "#000", visible: true },
        { id: "b", mapId: "map-1", name: "B", color: "#111", visible: true },
        { id: "c", mapId: "map-2", name: "C", color: "#222", visible: true },
      ],
      markers: [
        {
          id: "m1",
          mapId: "map-1",
          layerId: "b",
          entryIds: [],
          title: "Harbor",
          description: "",
          category: "Settlement",
          x: 20,
          y: 30,
          color: "#000",
          size: "Medium",
          startYear: null,
          endYear: null,
        },
      ],
    });
    useMapStore.getState().deleteLayer("b");
    expect(useMapStore.getState().layers.map((layer) => layer.id)).toEqual(["a", "c"]);
    expect(useMapStore.getState().markers[0]?.layerId).toBe("a");

    useMapStore.getState().deleteLayer("a");
    expect(useMapStore.getState().layers.map((layer) => layer.id)).toEqual(["a", "c"]);
  });
});
