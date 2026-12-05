import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MapConnection, MapMarker } from "../types";
import { useMapStore } from "./useMapStore";

const previous = useMapStore.getState();
function marker(id: string, mapId: string): MapMarker {
  return { id, mapId, layerId: "places", entryIds: [], title: id, description: "", category: "Settlement", x: 20, y: 20, color: "#000", size: "Medium", startYear: null, endYear: null };
}
const connection: Omit<MapConnection, "id"> = { mapId: "map-a", fromMarkerId: "a", toMarkerId: "b", type: "Road", label: "", color: "#000", dashed: false };
beforeEach(() => useMapStore.setState({ markers: [marker("a", "map-a"), marker("b", "map-a"), marker("c", "map-b")], connections: [] }));
afterEach(() => useMapStore.setState(previous));

describe("map connections", () => {
  it("rejects self-links, removed markers and targets from another map", () => {
    const add = useMapStore.getState().addConnection;
    expect(add({ ...connection, toMarkerId: "a" })).toBeNull();
    expect(add({ ...connection, toMarkerId: "missing" })).toBeNull();
    expect(add({ ...connection, toMarkerId: "c" })).toBeNull();
    expect(useMapStore.getState().connections).toEqual([]);
  });

  it("prevents duplicate routes while allowing different connection types", () => {
    const add = useMapStore.getState().addConnection;
    expect(add(connection)).not.toBeNull();
    expect(add(connection)).toBeNull();
    expect(add({ ...connection, fromMarkerId: "b", toMarkerId: "a" })).toBeNull();
    expect(add({ ...connection, type: "River" })).not.toBeNull();
    expect(useMapStore.getState().connections).toHaveLength(2);
  });
});
