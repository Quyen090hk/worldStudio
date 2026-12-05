import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Entry } from "../../entries/types";
import type { ManuscriptNode } from "../../manuscript/types";
import type { AssetRecord } from "../types";
import { createEntryDocument } from "../../entries/utils/entryDocument";
import { addAssetFile, deleteAssetFile } from "./assetActions";

const mocks = vi.hoisted(() => ({
  world: "origin", transitioning: false, assets: [] as AssetRecord[], entries: [] as Entry[], nodes: [] as ManuscriptNode[],
  save: vi.fn(), remove: vi.fn(), thumbnail: vi.fn(), load: vi.fn(), loadThumbnail: vi.fn(), shared: vi.fn(), persist: vi.fn(), entriesPersist: vi.fn(), nodesPersist: vi.fn(),
}));
vi.mock("../assetStorage", () => ({ saveAssetFile: mocks.save, removeAssetFile: mocks.remove, saveAssetThumbnail: mocks.thumbnail, loadAssetFile: mocks.load, loadAssetThumbnail: mocks.loadThumbnail }));
vi.mock("../stores/useAssetStore", () => ({ useAssetStore: { getState: () => ({ assets: mocks.assets, addAsset: (asset: AssetRecord) => { mocks.assets.push(asset); }, deleteAsset: (id: string) => { mocks.assets = mocks.assets.filter((asset) => asset.id !== id); } }) } }));
vi.mock("../../world/stores/useWorldRegistryStore", () => ({ useWorldRegistryStore: { getState: () => ({ activeWorldId: mocks.world }) } }));
vi.mock("../../world/workspaceActivity", () => ({ isWorldWorkspaceTransitioning: () => mocks.transitioning }));
vi.mock("../../world/worldResourceReferences", () => ({ isAssetReferencedByStoredWorld: mocks.shared }));
vi.mock("../../../shared/storage/database", () => ({ waitForIndexedDbStateWrites: mocks.persist }));
vi.mock("../../entries/stores/normalizedEntryStateStorage", () => ({ waitForEntryStateWrites: mocks.entriesPersist }));
vi.mock("../../manuscript/stores/normalizedManuscriptStateStorage", () => ({ waitForManuscriptStateWrites: mocks.nodesPersist }));
vi.mock("../../entries/stores/useEntryStore", () => ({ useEntryStore: {
  getState: () => ({ entries: mocks.entries }),
  setState: (update: { entries: Entry[] } | ((state: { entries: Entry[] }) => { entries: Entry[] })) => { mocks.entries = (typeof update === "function" ? update({ entries: mocks.entries }) : update).entries; },
} }));
vi.mock("../../manuscript/stores/useManuscriptStore", () => ({ useManuscriptStore: {
  getState: () => ({ nodes: mocks.nodes }),
  setState: (update: { nodes: ManuscriptNode[] } | ((state: { nodes: ManuscriptNode[] }) => { nodes: ManuscriptNode[] })) => { mocks.nodes = (typeof update === "function" ? update({ nodes: mocks.nodes }) : update).nodes; },
} }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.world = "origin"; mocks.transitioning = false; mocks.assets = []; mocks.entries = []; mocks.nodes = [];
  for (const fn of [mocks.save, mocks.remove, mocks.thumbnail, mocks.persist, mocks.entriesPersist, mocks.nodesPersist]) fn.mockResolvedValue(undefined);
  mocks.load.mockResolvedValue(new Blob(["original"])); mocks.loadThumbnail.mockResolvedValue(null); mocks.shared.mockResolvedValue(false);
});
afterEach(() => vi.unstubAllGlobals());

describe("asset mutation ownership", () => {
  it("does not publish into a world activated during file hashing", async () => {
    const file = new File(["sample"], "sample.txt", { type: "text/plain" });
    vi.spyOn(file, "arrayBuffer").mockImplementation(async () => { mocks.world = "destination"; return new TextEncoder().encode("sample").buffer; });
    await expect(addAssetFile(file)).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.assets).toHaveLength(0);
  });

  it("rolls back staged binary data when the world changes during a write", async () => {
    mocks.save.mockImplementationOnce(async () => { mocks.world = "destination"; });
    await expect(addAssetFile(new File(["sample"], "sample.txt"))).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.remove).toHaveBeenCalledWith(mocks.save.mock.calls[0][0]); expect(mocks.assets).toHaveLength(0);
  });

  it("cancels while a world transition still exposes the previous active ID", async () => {
    mocks.save.mockImplementationOnce(async () => { mocks.transitioning = true; });
    await expect(addAssetFile(new File(["sample"], "sample.txt"))).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.assets).toHaveLength(0); expect(mocks.remove).toHaveBeenCalledTimes(1);
  });

  it("reverts new metadata and binary data if persistence fails", async () => {
    mocks.persist.mockRejectedValueOnce(new Error("quota"));
    await expect(addAssetFile(new File(["sample"], "sample.txt"))).rejects.toThrow("quota");
    expect(mocks.assets).toHaveLength(0); expect(mocks.remove).toHaveBeenCalledTimes(1);
  });

  it("honors cancellation before any file work", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(addAssetFile(new File(["sample"], "sample.txt"), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe("asset deletion", () => {
  function seed() {
    const content = createEntryDocument({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Keep this prose" }] },
      { type: "assetImage", attrs: { assetId: "picture" } },
    ] });
    mocks.assets = [{ id: "picture", name: "picture.png" } as AssetRecord];
    mocks.entries = [{ id: "entry", title: "Entry", content, media: { primaryAssetId: "picture" } } as Entry];
    mocks.nodes = [{ id: "chapter", title: "Chapter", content, wordCount: 3 } as ManuscriptNode];
    return content;
  }

  it("clears current entry and manuscript image references and preserves prose", async () => {
    seed();
    await deleteAssetFile("picture");
    expect(mocks.entries[0].content).not.toContain("picture");
    expect(mocks.nodes[0].content).not.toContain("picture");
    expect(mocks.nodes[0].content).toContain("Keep this prose");
    expect(mocks.entries[0].media?.primaryAssetId).toBeUndefined();
    expect(mocks.assets).toHaveLength(0);
    expect(mocks.entriesPersist).toHaveBeenCalled(); expect(mocks.nodesPersist).toHaveBeenCalled();
  });

  it("keeps binary files referenced by another world", async () => {
    seed(); mocks.shared.mockResolvedValue(true);
    await deleteAssetFile("picture");
    expect(mocks.remove).not.toHaveBeenCalled(); expect(mocks.assets).toHaveLength(0);
  });

  it("preserves edits and new records made during awaited binary deletion", async () => {
    seed();
    mocks.remove.mockImplementationOnce(async () => {
      mocks.entries = [
        { ...mocks.entries[0], title: "Updated title", content: mocks.entries[0].content.replace("Keep this prose", "Latest author edit") },
        { id: "new-entry", title: "Created during deletion", content: "New prose" } as Entry,
      ];
      mocks.nodes = [
        { ...mocks.nodes[0], content: mocks.nodes[0].content.replace("Keep this prose", "Newest chapter edit") },
        { id: "new-chapter", content: "New chapter prose" } as ManuscriptNode,
      ];
    });
    await deleteAssetFile("picture");
    expect(mocks.entries).toHaveLength(2); expect(mocks.nodes).toHaveLength(2);
    expect(mocks.entries[0].title).toBe("Updated title");
    expect(mocks.entries[0].content).toContain("Latest author edit");
    expect(mocks.nodes[0].content).toContain("Newest chapter edit");
    expect(mocks.entries[0].content).not.toContain("picture");
    expect(mocks.nodes[0].content).not.toContain("picture");
    expect(mocks.entries[1].content).toBe("New prose");
    expect(mocks.nodes[1].content).toBe("New chapter prose");
  });

  it("restores the binary file if the world switches during physical deletion", async () => {
    const content = seed();
    mocks.remove.mockImplementationOnce(async () => { mocks.world = "destination"; });
    await expect(deleteAssetFile("picture")).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.save).toHaveBeenCalledWith("picture", expect.any(Blob));
    expect(mocks.entries[0].content).toBe(content);
  });

  it("restores references, metadata and binary data after a persistence failure", async () => {
    const content = seed(); mocks.entriesPersist.mockRejectedValueOnce(new Error("quota"));
    await expect(deleteAssetFile("picture")).rejects.toThrow("quota");
    expect(mocks.entries[0].content).toBe(content); expect(mocks.nodes[0].content).toBe(content);
    expect(mocks.assets).toHaveLength(1); expect(mocks.save).toHaveBeenCalledWith("picture", expect.any(Blob));
  });
});
