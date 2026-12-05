import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { createWorkspaceSnapshot, restoreWorkspaceSnapshot, type WorkspaceBackup } from "../settings/workspaceBackup";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import {
  MAX_MULTI_WORLD_COUNT,
  createMultiWorldBackup,
  parseMultiWorldBackup,
  prepareMultiWorldImport,
  restoreMultiWorldBackup,
} from "./multiWorldBackup";
import { useWorldRegistryStore, type WorldRecord } from "./stores/useWorldRegistryStore";
import { useWorldStore } from "./stores/useWorldStore";
import { switchWorld } from "./worldWorkspace";

const mocks = vi.hoisted(() => ({
  workspaces: new Map<string, WorkspaceBackup>(),
  flush: vi.fn(),
  stage: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("./hydrateWorkspaceStores", () => ({
  hydrateWorkspaceStores: () => Promise.resolve(),
  flushWorkspacePersistence: mocks.flush,
}));

vi.mock("./workspaceStorage", () => ({
  loadWorldWorkspace: (id: string) => Promise.resolve(mocks.workspaces.get(id)),
  saveWorldWorkspace: mocks.save,
  deleteWorldWorkspace: mocks.remove,
}));

vi.mock("./stores/useWorldRegistryStore", async (original) => ({
  ...await original<typeof import("./stores/useWorldRegistryStore")>(),
  stageWorldRegistry: mocks.stage,
}));

const empty = await createWorkspaceSnapshot();
const worldRecord = (id: string, name: string): WorldRecord => ({
  id,
  name,
  description: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.workspaces.clear();
  mocks.flush.mockResolvedValue(undefined);
  mocks.stage.mockResolvedValue(undefined);
  mocks.save.mockImplementation(async (id: string, snapshot: WorkspaceBackup) => {
    mocks.workspaces.set(id, snapshot);
  });
  mocks.remove.mockImplementation(async (id: string) => {
    mocks.workspaces.delete(id);
  });
  restoreWorkspaceSnapshot(structuredClone(empty));
});

describe("parseMultiWorldBackup", () => {
  it("rejects unrelated backup formats", () => {
    expect(() => parseMultiWorldBackup('{"format":"world-studio-backup","version":4}')).toThrow("invalid-format");
  });

  it("rejects duplicate world ids before restore", () => {
    const record = { id: "same", name: "World", description: "", createdAt: "", updatedAt: "" };
    expect(() => parseMultiWorldBackup(JSON.stringify({ format: "world-studio-multiworld-backup", version: 1, worlds: [{ record }, { record }] }))).toThrow("invalid-world");
  });

  it("rejects backups with an unreasonable number of worlds", () => {
    const worlds = Array.from({ length: MAX_MULTI_WORLD_COUNT + 1 }, (_, index) => ({
      record: { id: `world-${index}`, name: "World" },
      workspace: {},
    }));
    expect(() => parseMultiWorldBackup(JSON.stringify({
      format: "world-studio-multiworld-backup",
      version: 1,
      worlds,
    }))).toThrow("too-many-worlds");
  });
});

describe("cross-world shared manuscript backup", () => {
  function setupTwoWorldsWithSharedManuscript() {
    const worldA = structuredClone(empty);
    worldA.data.world.name = "World A";
    worldA.data.entries = [
      { id: "char-a", type: "Character", title: "Alice", summary: "", content: "", tags: [], createdAt: "", updatedAt: "" },
      { id: "loc-a", type: "Location", title: "Port A", summary: "", content: "", tags: [], createdAt: "", updatedAt: "" },
    ];
    worldA.data.timeline.items = [
      { id: "evt-a", entryId: null, title: "Event A", startYear: 10, endYear: null, description: "", color: null },
    ];

    const worldB = structuredClone(empty);
    worldB.data.world.name = "World B";
    worldB.data.entries = [
      { id: "char-b", type: "Character", title: "Bob", summary: "", content: "", tags: [], createdAt: "", updatedAt: "" },
      { id: "loc-b", type: "Location", title: "Citadel B", summary: "", content: "", tags: [], createdAt: "", updatedAt: "" },
    ];
    worldB.data.timeline.items = [
      { id: "evt-b", entryId: null, title: "Event B", startYear: 20, endYear: null, description: "", color: null },
    ];

    mocks.workspaces.set("world-a", worldA);
    mocks.workspaces.set("world-b", worldB);

    useWorldRegistryStore.getState().replace([worldRecord("world-a", "World A"), worldRecord("world-b", "World B")], "world-b");
    restoreWorkspaceSnapshot(structuredClone(worldB));
    useManuscriptStore.setState({
      manuscripts: [
        {
          id: "novel-1",
          worldId: "world-a",
          title: "Shared Chronicle",
          synopsis: "",
          status: "drafting",
          targetWordCount: null,
          createdAt: "",
          updatedAt: "",
        },
      ],
      nodes: [
        {
          id: "chap-a",
          manuscriptId: "novel-1",
          parentId: null,
          kind: "chapter",
          title: "Chapter in A",
          synopsis: "",
          content: "Scene in A",
          order: 0,
          status: "draft",
          povEntryId: "char-a",
          characterEntryIds: ["char-a"],
          locationEntryIds: ["loc-a"],
          timelineItemIds: ["evt-a"],
          createdAt: "",
          updatedAt: "",
        },
        {
          id: "chap-b",
          manuscriptId: "novel-1",
          parentId: null,
          kind: "chapter",
          title: "Chapter in B",
          synopsis: "",
          content: "Scene in B",
          order: 1,
          status: "draft",
          povEntryId: "char-b",
          characterEntryIds: ["char-b"],
          locationEntryIds: ["loc-b"],
          timelineItemIds: ["evt-b"],
          createdAt: "",
          updatedAt: "",
        },
      ],
      activeManuscriptByWorld: { "world-a": "novel-1", "world-b": "novel-1" },
      activeNodeByManuscript: { "novel-1": "chap-b" },
    });
  }

  it("preserves cross-world chapter links across export, replace restore, and world switching", async () => {
    setupTwoWorldsWithSharedManuscript();
    const exported = await createMultiWorldBackup();
    const parsed = parseMultiWorldBackup(JSON.stringify(exported));
    expect(parsed.sharedManuscripts?.nodes).toHaveLength(2);

    // Wipe local state before replace import
    restoreWorkspaceSnapshot(structuredClone(empty));
    useWorldRegistryStore.getState().replace([], "");

    const result = await restoreMultiWorldBackup(parsed, "replace");
    expect(result.imported).toBe(2);

    const chapterA = useManuscriptStore.getState().nodes.find((node) => node.id === "chap-a");
    const chapterB = useManuscriptStore.getState().nodes.find((node) => node.id === "chap-b");
    expect(chapterA).toMatchObject({
      povEntryId: "char-a",
      characterEntryIds: ["char-a"],
      locationEntryIds: ["loc-a"],
      timelineItemIds: ["evt-a"],
    });
    expect(chapterB).toMatchObject({
      povEntryId: "char-b",
      characterEntryIds: ["char-b"],
      locationEntryIds: ["loc-b"],
      timelineItemIds: ["evt-b"],
    });

    const newWorldA = useWorldRegistryStore.getState().worlds.find((w) => w.name === "World A")!;
    await switchWorld(newWorldA.id);
    expect(useEntryStore.getState().entries.map((e) => e.id)).toContain("char-a");
    expect(useTimelineStore.getState().items.map((i) => i.id)).toContain("evt-a");
    expect(useManuscriptStore.getState().nodes.find((node) => node.id === "chap-a")?.povEntryId).toBe("char-a");
    expect(useManuscriptStore.getState().nodes.find((node) => node.id === "chap-b")?.povEntryId).toBe("char-b");
  });

  it("merges backup manuscripts alongside existing local manuscripts without ID collisions", async () => {
    setupTwoWorldsWithSharedManuscript();
    const exported = await createMultiWorldBackup();
    const parsed = parseMultiWorldBackup(JSON.stringify(exported));

    // Set up a distinct existing local world that also has a manuscript named "novel-1" and node "chap-a"
    const localWorld = structuredClone(empty);
    localWorld.data.world.name = "Local World";
    mocks.workspaces.set("local-world", localWorld);
    restoreWorkspaceSnapshot(structuredClone(localWorld));
    useWorldRegistryStore.getState().replace([worldRecord("local-world", "Local World")], "local-world");
    useWorldStore.setState({ profile: { ...empty.data.world, name: "Local World" } });
    useManuscriptStore.setState({
      manuscripts: [
        { id: "novel-1", worldId: "local-world", title: "Local Work", synopsis: "", status: "drafting", targetWordCount: null, createdAt: "", updatedAt: "" },
      ],
      nodes: [
        { id: "chap-a", manuscriptId: "novel-1", parentId: null, kind: "chapter", title: "Local Chapter", synopsis: "", content: "Local prose", order: 0, status: "draft", povEntryId: null, characterEntryIds: [], locationEntryIds: [], timelineItemIds: [], createdAt: "", updatedAt: "" },
      ],
      activeManuscriptByWorld: { "local-world": "novel-1" },
      activeNodeByManuscript: { "novel-1": "chap-a" },
    });

    await restoreMultiWorldBackup(parsed, "merge");
    const state = useManuscriptStore.getState();
    expect(state.manuscripts).toHaveLength(2);
    expect(state.manuscripts.some((m) => m.title === "Local Work")).toBe(true);
    expect(state.manuscripts.some((m) => m.title === "Shared Chronicle")).toBe(true);
    expect(state.nodes).toHaveLength(3);
    expect(new Set(state.manuscripts.map((m) => m.id)).size).toBe(2);
    expect(new Set(state.nodes.map((n) => n.id)).size).toBe(3);
  });

  it("reconstructs merged manuscript links from legacy backups without sharedManuscripts", async () => {
    setupTwoWorldsWithSharedManuscript();
    const exported = await createMultiWorldBackup();
    const legacy = structuredClone(exported);
    delete legacy.sharedManuscripts;

    const parsed = parseMultiWorldBackup(JSON.stringify(legacy));
    const prepared = prepareMultiWorldImport(parsed);
    const mergedChapA = prepared.sharedManuscripts.nodes.find((n) => n.id === "chap-a");
    const mergedChapB = prepared.sharedManuscripts.nodes.find((n) => n.id === "chap-b");
    expect(mergedChapA?.povEntryId).toBe("char-a");
    expect(mergedChapB?.povEntryId).toBe("char-b");
  });
});
