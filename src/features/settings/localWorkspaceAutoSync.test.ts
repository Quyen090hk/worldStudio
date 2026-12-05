import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { hydrateWorkspaceStores } from "../world/hydrateWorkspaceStores";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { useWorldStore } from "../world/stores/useWorldStore";
import { startLocalWorkspaceAutoSync } from "./localWorkspaceAutoSync";
import { chooseLocalWorkspaceDirectory, getLocalSyncMetadata, syncWorkspaceToLocalDirectory, updateLocalSyncSettings } from "./localWorkspaceDirectory";
import { readLocalText, writeLocalText } from "./localWorkspaceFileSystem";
import { MemoryDirectory } from "./localWorkspaceTestUtils";
import { createReadableMirrorFiles } from "./workspaceReadableMirror";
import { createWorkspaceSnapshot } from "./workspaceBackup";

let root: MemoryDirectory;
let entryId: string;
let stop: () => void;
let sequence = 0;
beforeEach(async () => {
  vi.useFakeTimers();
  root = new MemoryDirectory();
  const surface = new EventTarget();
  Object.assign(surface, { showDirectoryPicker: async () => root.handle(), setTimeout, clearTimeout });
  vi.stubGlobal("window", surface); vi.stubGlobal("navigator", {});
  await hydrateWorkspaceStores();
  const worldId = `auto-test-${++sequence}`;
  useWorldRegistryStore.setState({ activeWorldId: worldId, worlds: [{ id: worldId, name: "Auto world", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" }] });
  useWorldStore.setState({ profile: { name: "Auto world", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" } });
  useEntryStore.setState({ entries: [], revisions: [] });
  entryId = useEntryStore.getState().createEntry({ title: "Gate", type: "Location", summary: "", tags: [], content: "Original" });
  await chooseLocalWorkspaceDirectory();
  stop = startLocalWorkspaceAutoSync();
});
afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("local workspace auto sync", () => {
  it("defaults to manual and respects a configured debounce", async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    expect(root.state.writes).toEqual([]);
    await updateLocalSyncSettings({ mode: "auto", delaySeconds: 5 });
    await vi.advanceTimersByTimeAsync(4999);
    expect(root.state.writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await readLocalText(root.handle(), "world.json")).not.toBeNull();
    expect((await getLocalSyncMetadata()).dirty).toBe(false);
  });

  it("ignores drawer state but tracks content changes", async () => {
    await syncWorkspaceToLocalDirectory();
    await updateLocalSyncSettings({ mode: "auto", delaySeconds: 5 });
    root.state.writes = [];
    useEntryStore.getState().openCreateEntry();
    useEntryStore.getState().closeDrawer();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(root.state.writes).toEqual([]);
    useEntryStore.getState().updateEntryContent(entryId, "Changed");
    await vi.advanceTimersByTimeAsync(5000);
    expect(root.state.writes.some((path) => path.startsWith("entries/"))).toBe(true);
  });

  it("pauses on external changes and never retries a blocked merge automatically", async () => {
    await syncWorkspaceToLocalDirectory();
    await updateLocalSyncSettings({ mode: "auto", delaySeconds: 5 });
    const path = createReadableMirrorFiles(await createWorkspaceSnapshot()).find((file) => file.id === entryId)!.path;
    await writeLocalText(root.handle(), path, (await readLocalText(root.handle(), path))!.replace("Original", "External"));
    root.state.writes = [];
    useEntryStore.getState().updateEntryContent(entryId, "Browser edit");
    await vi.advanceTimersByTimeAsync(5000);
    expect((await getLocalSyncMetadata()).blocked).toBe(true);
    useEntryStore.getState().updateEntryContent(entryId, "Another browser edit");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(root.state.writes).toEqual([]);
    expect(await readLocalText(root.handle(), path)).toContain("External");
  });

  it("cancels the old world's timer and stops cleanly", async () => {
    await updateLocalSyncSettings({ mode: "auto", delaySeconds: 5 });
    await vi.advanceTimersByTimeAsync(0);
    useWorldRegistryStore.setState({ activeWorldId: "unconnected-world" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(root.state.writes).toEqual([]);
    stop();
    useEntryStore.getState().updateEntryContent(entryId, "After stop");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(root.state.writes).toEqual([]);
  });
});
