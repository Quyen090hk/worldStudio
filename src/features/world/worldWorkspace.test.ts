import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorkspaceSnapshot, restoreWorkspaceSnapshot, type WorkspaceBackup } from "../settings/workspaceBackup";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { useWorldStore } from "./stores/useWorldStore";
import { useWorldRegistryStore, type WorldRecord } from "./stores/useWorldRegistryStore";
import { createWorldFromBackup, deleteWorld, switchWorld } from "./worldWorkspace";
import { isWorldWorkspaceTransitioning, withWorldWorkspaceTransition } from "./workspaceActivity";

const mocks = vi.hoisted(() => ({
  workspaces: new Map<string, WorkspaceBackup>(),
  flush: vi.fn(), stage: vi.fn(), save: vi.fn(), remove: vi.fn(),
}));
vi.mock("./hydrateWorkspaceStores", () => ({
  hydrateWorkspaceStores: () => Promise.resolve(), flushWorkspacePersistence: mocks.flush,
}));
vi.mock("./workspaceStorage", () => ({
  loadWorldWorkspace: (id: string) => Promise.resolve(mocks.workspaces.get(id)),
  saveWorldWorkspace: mocks.save, deleteWorldWorkspace: mocks.remove,
}));
vi.mock("./stores/useWorldRegistryStore", async (original) => ({
  ...await original<typeof import("./stores/useWorldRegistryStore")>(),
  stageWorldRegistry: mocks.stage,
}));

const empty = await createWorkspaceSnapshot();
const world = (id: string, name: string): WorldRecord => ({ id, name, description: "", createdAt: "", updatedAt: "" });
let target: WorkspaceBackup;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.workspaces.clear();
  mocks.flush.mockResolvedValue(undefined);
  mocks.stage.mockResolvedValue(undefined);
  mocks.save.mockImplementation(async (id: string, snapshot: WorkspaceBackup) => { mocks.workspaces.set(id, snapshot); });
  mocks.remove.mockImplementation(async (id: string) => { mocks.workspaces.delete(id); });
  restoreWorkspaceSnapshot(structuredClone(empty));
  useWorldRegistryStore.getState().replace([world("origin", "Origin"), world("target", "Target")], "origin");
  useWorldStore.setState({ profile: { ...empty.data.world, name: "Origin" } });
  useEntryStore.setState({ entries: [{ id: "original-entry", type: "Character", title: "Original", summary: "", content: "Unsaved original prose", tags: [], createdAt: "", updatedAt: "" }] });
  target = structuredClone(empty);
  target.data.world.name = "Target";
  target.data.entries = [{ ...useEntryStore.getState().entries[0], id: "target-entry", content: "Target prose" }];
  mocks.workspaces.set("target", target);
});

describe("world transition recovery", () => {
  it("restores the original world when target persistence fails", async () => {
    mocks.flush.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("quota"));
    await expect(switchWorld("target")).rejects.toThrow("quota");
    expect(useWorldRegistryStore.getState().activeWorldId).toBe("origin");
    expect(useWorldStore.getState().profile.name).toBe("Origin");
    expect(useEntryStore.getState().entries[0].content).toBe("Unsaved original prose");
    expect(mocks.workspaces.get("origin")?.data.entries[0].content).toBe("Unsaved original prose");
    expect(isWorldWorkspaceTransitioning()).toBe(false);
  });

  it("restores exact manuscript references when registry publication fails", async () => {
    const manuscript = { id: "novel", worldId: "another-world", title: "Novel", synopsis: "", status: "drafting" as const, targetWordCount: null, createdAt: "", updatedAt: "" };
    const node = { id: "chapter", manuscriptId: "novel", parentId: null, kind: "chapter" as const, title: "Chapter", synopsis: "", content: "Manuscript prose", order: 0, status: "draft" as const, povEntryId: "foreign-character", characterEntryIds: ["foreign-character"], locationEntryIds: [], timelineItemIds: [], createdAt: "", updatedAt: "" };
    useManuscriptStore.setState({ manuscripts: [manuscript], nodes: [node] });
    mocks.stage.mockRejectedValueOnce(new Error("registry unavailable"));
    await expect(switchWorld("target")).rejects.toThrow("registry unavailable");
    expect(useManuscriptStore.getState().nodes).toEqual([node]);
    expect(useWorldStore.getState().profile.name).toBe("Origin");
    expect(mocks.stage).toHaveBeenLastCalledWith(expect.any(Array), "origin");
  });

  it("does not leave imported content or a partial world after an import commit fails", async () => {
    target.data.manuscripts.items = [{ id: "imported-work", worldId: "foreign", title: "Imported", synopsis: "", status: "drafting", targetWordCount: null, createdAt: "", updatedAt: "" }];
    mocks.stage.mockRejectedValueOnce(new Error("registry unavailable"));
    await expect(createWorldFromBackup(target)).rejects.toThrow("registry unavailable");
    expect(useWorldRegistryStore.getState().worlds.map((item) => item.id)).toEqual(["origin", "target"]);
    expect(useWorldRegistryStore.getState().activeWorldId).toBe("origin");
    expect(useEntryStore.getState().entries[0].id).toBe("original-entry");
    expect(useManuscriptStore.getState().manuscripts).toEqual([]);
    expect(mocks.remove).toHaveBeenCalledWith(expect.stringMatching(/^world-/));
  });

  it("still publishes successful switches", async () => {
    await switchWorld("target");
    expect(useWorldRegistryStore.getState().activeWorldId).toBe("target");
    expect(useWorldStore.getState().profile.name).toBe("Target");
    expect(useEntryStore.getState().entries[0].id).toBe("target-entry");
  });

  it("restores the active world and its registry if deleting its snapshot fails", async () => {
    const original = await createWorkspaceSnapshot();
    mocks.workspaces.set("origin", original);
    mocks.remove.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(deleteWorld("origin")).rejects.toThrow("storage unavailable");
    expect(useWorldRegistryStore.getState().activeWorldId).toBe("origin");
    expect(useWorldRegistryStore.getState().worlds.map((item) => item.id)).toEqual(["origin", "target"]);
    expect(useEntryStore.getState().entries[0].id).toBe("original-entry");
    expect(mocks.workspaces.get("origin")).toEqual(original);
  });
});

describe("world transition ordering", () => {
  it("queues overlapping transitions and continues after a failed transition", async () => {
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const first = withWorldWorkspaceTransition(async () => {
      events.push("first-start");
      await gate;
      events.push("first-end");
      throw new Error("first failed");
    });
    const firstFailure = expect(first).rejects.toThrow("first failed");
    const second = withWorldWorkspaceTransition(async () => { events.push("second"); });
    await Promise.resolve();
    expect(events).toEqual(["first-start"]);
    expect(isWorldWorkspaceTransitioning()).toBe(true);
    release();
    await Promise.all([firstFailure, second]);
    expect(events).toEqual(["first-start", "first-end", "second"]);
    expect(isWorldWorkspaceTransitioning()).toBe(false);
  });
});
