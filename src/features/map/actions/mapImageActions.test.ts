import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorldRegistryStore } from "../../world/stores/useWorldRegistryStore";
import { useMapStore } from "../stores/useMapStore";
import { deleteMapWithImage, replaceMapImage } from "./mapImageActions";
import { withWorldWorkspaceOperation } from "../../world/workspaceActivity";

const storage = vi.hoisted(() => ({
  load: vi.fn(), save: vi.fn(), remove: vi.fn(), shared: vi.fn(), flush: vi.fn(), transitioning: false,
}));
vi.mock("../utils/mapImageStorage", () => ({
  loadMapImage: storage.load, saveMapImage: storage.save, removeMapImage: storage.remove,
}));
vi.mock("../../world/worldResourceReferences", () => ({ isMapImageReferencedByStoredWorld: storage.shared }));
vi.mock("../../world/workspaceActivity", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../world/workspaceActivity")>(),
  isWorldWorkspaceTransitioning: () => storage.transitioning,
}));
vi.mock("../../../shared/storage/database", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../shared/storage/database")>(),
  waitForIndexedDbStateWrites: storage.flush,
}));

const originalState = useMapStore.getState();
const originalWorldId = useWorldRegistryStore.getState().activeWorldId;
const oldImage = new Blob(["original"], { type: "image/png" });
const newImage = new Blob(["replacement"], { type: "image/png" });

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  storage.transitioning = false;
  storage.load.mockResolvedValue(oldImage);
  storage.save.mockResolvedValue(undefined);
  storage.remove.mockResolvedValue(undefined);
  storage.shared.mockResolvedValue(false);
  storage.flush.mockResolvedValue(undefined);
  useWorldRegistryStore.setState({ activeWorldId: "world-original" });
  useMapStore.setState({
    maps: [
      { id: "map-a", name: "A", scale: "World", description: "", createdAt: "" },
      { id: "map-b", name: "B", scale: "City", description: "", createdAt: "" },
    ],
    activeMapId: "map-a",
    layers: [{ id: "layer-a", mapId: "map-a", name: "Places", color: "#000", visible: true }],
    markers: [], connections: [],
  });
});

afterEach(() => {
  useMapStore.setState(originalState);
  useWorldRegistryStore.setState({ activeWorldId: originalWorldId });
});

describe("map image ownership", () => {
  it("cancels before writing when the world changes during the shared-image check", async () => {
    const gate = deferred();
    storage.shared.mockImplementationOnce(async () => { await gate.promise; return false; });
    const operation = replaceMapImage("map-a", newImage);
    await vi.waitFor(() => expect(storage.shared).toHaveBeenCalled());
    useWorldRegistryStore.setState({ activeWorldId: "world-other" });
    gate.resolve();
    await expect(operation).rejects.toMatchObject({ name: "AbortError" });
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("restores the original image when a world transition starts during a write", async () => {
    const gate = deferred();
    storage.save.mockImplementationOnce(() => gate.promise);
    const operation = replaceMapImage("map-a", newImage);
    await vi.waitFor(() => expect(storage.save).toHaveBeenCalledWith("map-a", newImage));
    storage.transitioning = true;
    gate.resolve();
    await expect(operation).rejects.toMatchObject({ name: "AbortError" });
    expect(storage.save).toHaveBeenLastCalledWith("map-a", oldImage);
    expect(useMapStore.getState().maps[0].id).toBe("map-a");
  });

  it("removes a staged shared image if the page cancels before publication", async () => {
    storage.shared.mockResolvedValue(true);
    const gate = deferred();
    storage.save.mockImplementationOnce(() => gate.promise);
    const controller = new AbortController();
    const operation = replaceMapImage("map-a", newImage, controller.signal);
    await vi.waitFor(() => expect(storage.save).toHaveBeenCalled());
    const stagedId = storage.save.mock.calls[0][0];
    expect(stagedId).not.toBe("map-a");
    controller.abort(); gate.resolve();
    await expect(operation).rejects.toMatchObject({ name: "AbortError" });
    expect(storage.remove).toHaveBeenCalledWith(stagedId);
    expect(useMapStore.getState().layers[0].mapId).toBe("map-a");
  });

  it("publishes a shared-image copy with all map references updated", async () => {
    storage.shared.mockResolvedValue(true);
    const nextId = await replaceMapImage("map-a", newImage);
    expect(nextId).not.toBe("map-a");
    expect(storage.save).toHaveBeenCalledWith(nextId, newImage);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(useMapStore.getState().activeMapId).toBe(nextId);
    expect(useMapStore.getState().layers[0].mapId).toBe(nextId);
  });

  it("restores a removed image without deleting the new world's map", async () => {
    const gate = deferred();
    storage.remove.mockImplementationOnce(() => gate.promise);
    const operation = deleteMapWithImage("map-a");
    await vi.waitFor(() => expect(storage.remove).toHaveBeenCalledWith("map-a"));
    const otherMaps = useMapStore.getState().maps.map((map) => ({ ...map, name: `Other ${map.name}` }));
    useMapStore.setState({ maps: otherMaps });
    useWorldRegistryStore.setState({ activeWorldId: "world-other" });
    gate.resolve();
    await expect(operation).rejects.toMatchObject({ name: "AbortError" });
    expect(storage.save).toHaveBeenCalledWith("map-a", oldImage);
    expect(useMapStore.getState().maps).toBe(otherMaps);
  });

  it("leaves map records intact when image removal fails", async () => {
    storage.remove.mockRejectedValueOnce(new Error("storage-failed"));
    await expect(deleteMapWithImage("map-a")).rejects.toThrow("storage-failed");
    expect(useMapStore.getState().maps).toHaveLength(2);
    expect(useMapStore.getState().layers).toHaveLength(1);
  });

  it("keeps shared images and prevents deletion of the last map", async () => {
    storage.shared.mockResolvedValue(true);
    expect(await deleteMapWithImage("map-a")).toBe(true);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(useMapStore.getState().layers).toHaveLength(0);
    expect(await deleteMapWithImage("map-b")).toBe(false);
    expect(useMapStore.getState().maps).toHaveLength(1);
  });

  it("restores deleted records after persistence failure and preserves edits made while waiting", async () => {
    const store = useMapStore.getState();
    const marker = { mapId: "map-a", layerId: "layer-a", title: "Place", description: "", entryIds: [], category: "Settlement" as const, x: 10, y: 20, color: "#000", size: "Medium" as const, startYear: null, endYear: null };
    const from = store.addMarker(marker);
    const to = store.addMarker({ ...marker, title: "Destination" });
    const connection = store.addConnection({ mapId: "map-a", fromMarkerId: from, toMarkerId: to, type: "Road", label: "Route", color: "#000", dashed: false });
    const gate = deferred();
    storage.flush.mockImplementationOnce(async () => { await gate.promise; throw new Error("metadata-failed"); });
    const operation = deleteMapWithImage("map-a");
    await vi.waitFor(() => expect(storage.flush).toHaveBeenCalledTimes(1));
    expect(useMapStore.getState().maps.some((map) => map.id === "map-a")).toBe(false);
    store.updateMap("map-b", { name: "Edited while deleting" });
    const newMapId = store.createMap("New map", "City");
    const addedLayer = store.addLayer("map-b", "New layer");
    const addedMarker = store.addMarker({ ...marker, mapId: "map-b", layerId: addedLayer });
    // A world snapshot queued behind the commit must see the completed rollback.
    const queuedSnapshot = withWorldWorkspaceOperation(async () => useMapStore.getState());
    gate.resolve();
    await expect(operation).rejects.toThrow("metadata-failed");
    const state = await queuedSnapshot;
    expect(state.maps.map((map) => map.name)).toEqual(["A", "Edited while deleting", "New map"]);
    expect(state.activeMapId).toBe(newMapId);
    expect(state.layers.map((layer) => layer.id)).toEqual(expect.arrayContaining(["layer-a", addedLayer]));
    expect(state.markers.map((item) => item.id)).toEqual(expect.arrayContaining([from, to, addedMarker]));
    expect(state.connections.map((item) => item.id)).toContain(connection);
    expect(storage.save).toHaveBeenCalledWith("map-a", oldImage);
    expect(storage.flush).toHaveBeenCalledTimes(2);
  });

  it("reverts a shared-image remap after persistence failure without losing later edits", async () => {
    storage.shared.mockResolvedValue(true);
    const gate = deferred();
    storage.flush.mockImplementationOnce(async () => { await gate.promise; throw new Error("metadata-failed"); });
    const operation = replaceMapImage("map-a", newImage);
    await vi.waitFor(() => expect(storage.flush).toHaveBeenCalledTimes(1));
    const store = useMapStore.getState();
    const copiedId = store.activeMapId;
    expect(copiedId).not.toBe("map-a");
    store.updateMap(copiedId, { description: "An edit during image persistence" });
    store.updateMap("map-b", { name: "Other map edit" });
    store.toggleLayer("layer-a");
    const newLayerId = store.addLayer(copiedId, "Created while saving");
    gate.resolve();
    await expect(operation).rejects.toThrow("metadata-failed");
    expect(useMapStore.getState().maps).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "map-a", description: "An edit during image persistence" }),
      expect.objectContaining({ id: "map-b", name: "Other map edit" }),
    ]));
    expect(useMapStore.getState().activeMapId).toBe("map-a");
    expect(useMapStore.getState().layers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "layer-a", mapId: "map-a", visible: false }),
      expect.objectContaining({ id: newLayerId, mapId: "map-a", name: "Created while saving" }),
    ]));
    expect(storage.remove).toHaveBeenCalledWith(copiedId);
    expect(storage.remove).not.toHaveBeenCalledWith("map-a");
    expect(storage.flush).toHaveBeenCalledTimes(2);
  });

  it("keeps a staged image if the metadata rollback also cannot be persisted", async () => {
    storage.shared.mockResolvedValue(true);
    storage.flush.mockRejectedValueOnce(new Error("metadata-failed"));
    storage.flush.mockRejectedValueOnce(new Error("rollback-failed"));
    await expect(replaceMapImage("map-a", newImage)).rejects.toThrow("metadata-failed");
    expect(useMapStore.getState().activeMapId).toBe("map-a");
    expect(storage.remove).not.toHaveBeenCalled();
  });
});
