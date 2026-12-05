import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteRecord, STORE_STATE, writeRecord } from "../../shared/storage/database";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { createEntryDocument } from "../entries/utils/entryDocument";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { hydrateWorkspaceStores } from "../world/hydrateWorkspaceStores";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { useWorldStore } from "../world/stores/useWorldStore";
import { withWorldWorkspaceTransition } from "../world/workspaceActivity";
import { activeLocalWorldId, chooseLocalWorkspaceDirectory, disconnectLocalWorkspaceDirectory, getLocalDirectoryConnection, getLocalDirectoryStatus, getLocalSyncMetadata, getLocalSyncSettings, inspectLocalWorkspaceDirectory, LocalSyncReviewRequired, markLocalWorkspaceChanged, syncWorkspaceToLocalDirectory, updateLocalSyncSettings } from "./localWorkspaceDirectory";
import { listLocalFiles, readLocalText, removeLocalFile, writeLocalText } from "./localWorkspaceFileSystem";
import { MemoryDirectory } from "./localWorkspaceTestUtils";
import { createReadableMirrorFiles } from "./workspaceReadableMirror";
import { createWorkspaceSnapshot } from "./workspaceBackup";

let root: MemoryDirectory;
let sequence = 0;
let entryId: string;
beforeEach(async () => {
  root = new MemoryDirectory();
  const surface = new EventTarget();
  Object.assign(surface, { showDirectoryPicker: vi.fn(async () => root.handle()), setTimeout, clearTimeout });
  vi.stubGlobal("window", surface);
  vi.stubGlobal("navigator", {});
  await hydrateWorkspaceStores();
  const worldId = `local-test-${++sequence}`;
  useWorldRegistryStore.setState({ activeWorldId: worldId, worlds: [{ id: worldId, name: "Test world", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" }] });
  useWorldStore.setState({ profile: { name: "Test world", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" } });
  useEntryStore.setState({ entries: [], revisions: [] });
  useManuscriptStore.setState({ manuscripts: [], nodes: [], activeManuscriptByWorld: {}, activeNodeByManuscript: {} });
  entryId = useEntryStore.getState().createEntry({ title: "Gate", type: "Location", summary: "Border", tags: [], content: createEntryDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Old text" }] }] }) });
  await deleteRecord(STORE_STATE, "world-studio.local-workspace-directory.v1");
  await chooseLocalWorkspaceDirectory();
});
afterEach(() => { vi.unstubAllGlobals(); });

async function entryPath() {
  return createReadableMirrorFiles(await createWorkspaceSnapshot()).find((file) => file.id === entryId)!.path;
}
async function localEdit(body: string) {
  const path = await entryPath();
  const original = (await readLocalText(root.handle(), path))!;
  await writeLocalText(root.handle(), path, original.replace("Old text", body));
  return path;
}

describe("local workspace sync", () => {
  it("binds directories and settings to a world, and disconnects without removing files", async () => {
    await syncWorkspaceToLocalDirectory();
    await updateLocalSyncSettings({ mode: "auto", delaySeconds: 15, snapshotLimit: 5 });
    const firstWorld = activeLocalWorldId();
    useWorldRegistryStore.setState({ activeWorldId: "other-world", worlds: [...useWorldRegistryStore.getState().worlds, { id: "other-world", name: "Other", description: "", createdAt: "2026-02-01", updatedAt: "2026-02-01" }] });
    expect(await getLocalDirectoryStatus()).toEqual({ state: "disconnected" });
    await expect(chooseLocalWorkspaceDirectory()).rejects.toThrow("directory-world-mismatch");
    useWorldRegistryStore.setState({ activeWorldId: firstWorld });
    expect((await getLocalSyncSettings()).delaySeconds).toBe(15);
    await disconnectLocalWorkspaceDirectory();
    expect(await getLocalDirectoryStatus()).toEqual({ state: "disconnected" });
    expect(await readLocalText(root.handle(), "world.json")).not.toBeNull();
  });

  it("writes only changed files and skips an unchanged backup", async () => {
    await syncWorkspaceToLocalDirectory();
    root.state.writes = [];
    expect((await syncWorkspaceToLocalDirectory()).written).toBe(0);
    expect(root.state.writes).toEqual([]);
    useEntryStore.getState().updateEntryContent(entryId, "New body");
    markLocalWorkspaceChanged();
    await syncWorkspaceToLocalDirectory();
    expect(root.state.writes.filter((path) => path.startsWith("entries/"))).toEqual([await entryPath()]);
    expect((await getLocalSyncMetadata()).dirty).toBe(false);
  });

  it("stops before any write for external edits, then merges with recovery copies", async () => {
    await syncWorkspaceToLocalDirectory();
    const path = await localEdit("Local text");
    root.state.writes = [];
    await expect(syncWorkspaceToLocalDirectory()).rejects.toBeInstanceOf(LocalSyncReviewRequired);
    expect(root.state.writes).toEqual([]);
    expect((await getLocalSyncMetadata()).blocked).toBe(true);
    const inspection = await inspectLocalWorkspaceDirectory();
    expect(inspection.changes.find((change) => change.path === path)).toMatchObject({ kind: "local-only", canImport: true });
    await syncWorkspaceToLocalDirectory({ fingerprint: inspection.fingerprint, resolutions: { [path]: "local" } });
    expect(useEntryStore.getState().entries[0].content).toContain("Local text");
    expect(useEntryStore.getState().revisions.some((revision) => revision.content.includes("Old text"))).toBe(true);
    expect(root.state.writes.some((name) => name.endsWith("browser-backup.json"))).toBe(true);
    expect(root.state.writes.some((name) => name.startsWith(".world-studio/recovery/") && name.endsWith(path))).toBe(true);
    expect((await getLocalSyncMetadata()).blocked).toBe(false);
  });

  it("keeps two distinct entries for a conflict", async () => {
    await syncWorkspaceToLocalDirectory();
    const path = await localEdit("Local text");
    useEntryStore.getState().updateEntryContent(entryId, "Browser text");
    const inspection = await inspectLocalWorkspaceDirectory();
    expect(inspection.summary.conflict).toBe(1);
    await syncWorkspaceToLocalDirectory({ fingerprint: inspection.fingerprint, resolutions: { [path]: "both" } });
    const entries = useEntryStore.getState().entries;
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(2);
    expect(entries.find((entry) => entry.id === entryId)?.content).toBe("Browser text");
    expect(entries.find((entry) => entry.id !== entryId)?.content).toContain("Local text");
  });

  it("rejects a stale preview without changing either copy", async () => {
    await syncWorkspaceToLocalDirectory();
    const path = await localEdit("Local text");
    const inspection = await inspectLocalWorkspaceDirectory();
    await writeLocalText(root.handle(), path, (await readLocalText(root.handle(), path))!.replace("Local text", "Later local text"));
    root.state.writes = [];
    await expect(syncWorkspaceToLocalDirectory({ fingerprint: inspection.fingerprint, resolutions: { [path]: "browser" } })).rejects.toBeInstanceOf(LocalSyncReviewRequired);
    expect(root.state.writes).toEqual([]);
    expect(useEntryStore.getState().entries[0].content).toContain("Old text");
    expect(await readLocalText(root.handle(), path)).toContain("Later local text");
  });

  it("treats missing files as reviewable restoration, never browser deletion", async () => {
    await syncWorkspaceToLocalDirectory();
    const path = await entryPath();
    await removeLocalFile(root.handle(), path);
    const inspection = await inspectLocalWorkspaceDirectory();
    expect(inspection.changes.find((change) => change.path === path)).toMatchObject({ issue: "missing", canImport: false });
    await expect(syncWorkspaceToLocalDirectory({ resolutions: { [path]: "local" } })).rejects.toBeInstanceOf(LocalSyncReviewRequired);
    await syncWorkspaceToLocalDirectory({ fingerprint: inspection.fingerprint, resolutions: { [path]: "browser" } });
    expect(useEntryStore.getState().entries).toHaveLength(1);
    expect(await readLocalText(root.handle(), path)).toContain("Old text");
  });

  it("aborts a failed file write and resumes from an interrupted journal", async () => {
    await syncWorkspaceToLocalDirectory();
    const path = await entryPath();
    useEntryStore.getState().updateEntryContent(entryId, "Changed browser text");
    root.state.failOnce = path;
    await expect(syncWorkspaceToLocalDirectory()).rejects.toThrow("Disk full");
    expect(root.state.aborted).toContain(path);
    expect(await readLocalText(root.handle(), path)).toContain("Old text");
    expect((await getLocalSyncMetadata()).lastError).toBe(true);
    await syncWorkspaceToLocalDirectory();
    expect(await readLocalText(root.handle(), path)).toContain("Changed browser text");
    expect(await readLocalText(root.handle(), ".world-studio/pending-sync.json")).toBeNull();
  });

  it("keeps edits made during writing pending and preserves unknown files", async () => {
    await writeLocalText(root.handle(), "entries/personal-notes.md", "Not managed");
    let edited = false;
    root.state.beforeWrite = (path) => {
      if (!edited && path.startsWith("entries/")) { edited = true; markLocalWorkspaceChanged(); }
    };
    await syncWorkspaceToLocalDirectory();
    expect((await getLocalSyncMetadata()).dirty).toBe(true);
    expect(await readLocalText(root.handle(), "entries/personal-notes.md")).toBe("Not managed");
  });

  it("detects a disk edit made after opening a writable stream", async () => {
    await syncWorkspaceToLocalDirectory();
    const path = await entryPath();
    useEntryStore.getState().updateEntryContent(entryId, "Browser change");
    let edited = false;
    root.state.beforeWrite = async (name) => {
      if (name === path && !edited) { edited = true; await writeLocalText(root.handle(), path, "Late disk edit"); }
    };
    await expect(syncWorkspaceToLocalDirectory()).rejects.toThrow("local-file-changed");
    expect(await readLocalText(root.handle(), path)).toBe("Late disk edit");
    expect(root.state.aborted).toContain(path);
  });

  it("retries a failed first sync without leaving an empty managed file", async () => {
    const path = await entryPath();
    root.state.failOnce = path;
    await expect(syncWorkspaceToLocalDirectory()).rejects.toThrow("Disk full");
    expect(await readLocalText(root.handle(), path)).toBeNull();
    await syncWorkspaceToLocalDirectory();
    expect(await readLocalText(root.handle(), path)).toContain("Old text");
  });

  it("serializes concurrent sync requests", async () => {
    const results = await Promise.all([syncWorkspaceToLocalDirectory(), syncWorkspaceToLocalDirectory()]);
    expect(results[0].written).toBeGreaterThan(0);
    expect(results[1].written).toBe(0);
  });

  it("does not let a stale tab overwrite another tab's committed baseline", async () => {
    await syncWorkspaceToLocalDirectory();
    const path = ".world-studio/readable-mirror.json";
    const manifest = JSON.parse((await readLocalText(root.handle(), path))!) as Record<string, unknown>;
    await writeLocalText(root.handle(), path, JSON.stringify({ ...manifest, clientId: "another-tab", generatedAt: new Date(Date.now() + 1000).toISOString(), dataHash: "newer-state" }));
    root.state.writes = [];
    await expect(syncWorkspaceToLocalDirectory()).rejects.toThrow("workspace-updated-in-another-tab");
    expect(root.state.writes).toEqual([]);
  });

  it("rejects manifests that claim an unrelated personal file", async () => {
    await syncWorkspaceToLocalDirectory();
    await writeLocalText(root.handle(), "entries/personal.md", "Personal content");
    const path = ".world-studio/readable-mirror.json";
    const manifest = JSON.parse((await readLocalText(root.handle(), path))!) as { files: unknown[] };
    manifest.files.push({ path: "entries/personal.md", id: "personal", kind: "generated", hash: null });
    await writeLocalText(root.handle(), path, JSON.stringify(manifest));
    root.state.writes = [];
    await expect(syncWorkspaceToLocalDirectory()).rejects.toThrow();
    expect(root.state.writes).toEqual([]);
    expect(await readLocalText(root.handle(), "entries/personal.md")).toBe("Personal content");
  });

  it("refuses to sync during a world transition", async () => {
    await withWorldWorkspaceTransition(async () => { await expect(syncWorkspaceToLocalDirectory()).rejects.toThrow("workspace-changed"); });
    expect(root.state.writes).toEqual([]);
  });

  it("cleans renamed manuscript files, merges sections and retains configured snapshots", async () => {
    const store = useManuscriptStore.getState();
    const manuscriptId = store.createManuscript(activeLocalWorldId(), "Book");
    const nodeId = store.createNode(manuscriptId, null, "chapter", "Chapter");
    store.updateNode(nodeId, { content: "Old text" });
    await updateLocalSyncSettings({ snapshotLimit: 1 });
    await syncWorkspaceToLocalDirectory();
    const files = createReadableMirrorFiles(await createWorkspaceSnapshot());
    const sectionPath = files.find((file) => file.id === nodeId)!.path;
    const exportPath = files.find((file) => file.id === manuscriptId)!.path;
    await writeLocalText(root.handle(), sectionPath, (await readLocalText(root.handle(), sectionPath))!.replace("Old text", "Section text"));
    const inspection = await inspectLocalWorkspaceDirectory();
    await syncWorkspaceToLocalDirectory({ fingerprint: inspection.fingerprint, resolutions: { [sectionPath]: "local" } });
    expect(useManuscriptStore.getState().nodes.find((node) => node.id === nodeId)?.content).toContain("Section text");
    store.updateManuscript(manuscriptId, { title: "Renamed book" });
    await syncWorkspaceToLocalDirectory();
    expect(await readLocalText(root.handle(), exportPath)).toBeNull();
    expect(await listLocalFiles(root.handle(), ".world-studio/backups")).toHaveLength(1);
  });

  it("migrates a legacy global handle only to the current world with manual sync", async () => {
    await disconnectLocalWorkspaceDirectory();
    await writeRecord(STORE_STATE, "world-studio.local-workspace-directory.v1", root.handle());
    await writeRecord(STORE_STATE, "world-studio.local-workspace-sync.v1", { syncing: true, dirty: false, lastSyncedAt: "2026-01-01", lastError: false });
    expect((await getLocalDirectoryConnection())?.worldId).toBe(activeLocalWorldId());
    expect((await getLocalSyncMetadata()).syncing).toBe(false);
    expect((await getLocalSyncSettings()).mode).toBe("manual");
    expect(await getLocalDirectoryConnection("different-world")).toBeNull();
  });
});
