import { useEntryStore } from "../entries/stores/useEntryStore";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { flushWorkspacePersistence } from "../world/hydrateWorkspaceStores";
import { isWorldWorkspaceTransitioning } from "../world/workspaceActivity";
import { createWorkspaceBackup, createWorkspaceSnapshot, serializeWorkspaceBackup, type WorkspaceBackup } from "./workspaceBackup";
import { activeLocalWorldId, checkDirectoryOwner, directoryPermission, getLocalDirectoryConnection, localWorkspaceRevision, updateLocalSyncMetadata, type LocalDirectoryConnection } from "./localWorkspaceConnection";
import { listLocalFiles, readLocalText, removeLocalFile, validateLocalPath, writeLocalText } from "./localWorkspaceFileSystem";
import { createReadableMirrorFiles, parseLocalEntry, parseLocalSection, type ReadableMirrorFile } from "./workspaceReadableMirror";
import { classifySyncChange, contentHash, summarizeSyncChanges, type SyncChange } from "./workspaceSyncDiff";

export * from "./localWorkspaceConnection";
const MANIFEST_PATH = ".world-studio/readable-mirror.json";
const JOURNAL_PATH = ".world-studio/pending-sync.json";
/** 生成用于本地会话或同步运行记录的随机唯一 ID。 */
function newLocalId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
const SESSION_STARTED_AT = Date.now();
const SESSION_ID = newLocalId();
type MirrorRecord = { path: string; id: string; kind: "entry" | "section" | "generated"; hash: string | null };
type MirrorManifest = { version: 3; worldId: string; generatedAt: string; dataHash: string; files: MirrorRecord[]; clientId?: string };
type SyncJournal = { worldId: string; files: MirrorRecord[] };
export type LocalSyncResolution = "browser" | "local" | "both";
export type LocalSyncChange = SyncChange & { documentKind: MirrorRecord["kind"]; canImport: boolean; browserText?: string | null; localText?: string | null; issue?: "missing" | "invalid" | "generated" | "deleted-browser" };
export type LocalSyncInspection = { worldId: string; fingerprint: string; changes: LocalSyncChange[]; summary: ReturnType<typeof summarizeSyncChanges>; needsReview: boolean };
export class LocalSyncReviewRequired extends Error {
  readonly inspection: LocalSyncInspection;
  constructor(inspection: LocalSyncInspection) { super("local-sync-review-required"); this.inspection = inspection; }
}
type InspectionState = { inspection: LocalSyncInspection; files: ReadableMirrorFile[]; local: Map<string, string | null>; manifest: MirrorManifest | null; snapshot: WorkspaceBackup; revision: number };

/** 校验并返回路径是否属于受管本地镜像文件白名单。 */
function managedPath(path: string) {
  validateLocalPath(path);
  return path === "world.json" || path === "entries/index.json" || path === "manuscripts/index.json"
    || /^entries\/(?:characters|locations|organizations|items|events)\/[^/]+--[^/]+\.md$/u.test(path)
    || /^manuscripts\/[^/]+--[^/]+\.md$/u.test(path)
    || /^manuscripts\/sections\/[^/]+\/[^/]+--[^/]+\.md$/u.test(path);
}
/** 校验清单文件中的单条镜像文件记录格式是否合法。 */
function recordValid(value: unknown): value is MirrorRecord {
  if (!value || typeof value !== "object") return false;
  const item = value as MirrorRecord;
  return typeof item.path === "string" && managedPath(item.path) && typeof item.id === "string" && ["entry", "section", "generated"].includes(item.kind) && (item.hash === null || typeof item.hash === "string");
}
/** 为可读镜像文件列表生成包含内容哈希的清单记录数组。 */
function recordsFor(files: ReadableMirrorFile[]): MirrorRecord[] {
  return files.map((file) => ({ path: file.path, id: file.id ?? file.path, kind: file.kind ?? "generated", hash: contentHash(file.content) }));
}
/** 根据工作区快照生成需要同步到本地目录的全部可读镜像文件。 */
function filesFor(snapshot: WorkspaceBackup): ReadableMirrorFile[] {
  return [...createReadableMirrorFiles(snapshot), { path: "world.json", content: JSON.stringify({ format: "world-studio-workspace", version: 1, world: snapshot.data.world }, null, 2), kind: "generated" }];
}
/** 断言当前活跃世界仍为指定世界且未处于切换过渡状态。 */
function assertWorld(worldId: string) {
  if (activeLocalWorldId() !== worldId || isWorldWorkspaceTransitioning()) throw new Error("workspace-changed");
}
/** 断言本地目录连接依然指向当前世界的同一物理目录。 */
async function assertConnection(connection: LocalDirectoryConnection) {
  assertWorld(connection.worldId);
  const current = await getLocalDirectoryConnection(connection.worldId);
  if (!current || !await current.handle.isSameEntry(connection.handle)) throw new Error("workspace-changed");
  assertWorld(connection.worldId);
}
/** 获取并校验当前活跃世界的本地目录连接、读写权限及目录归属。 */
async function context(requestPermission: boolean) {
  const worldId = activeLocalWorldId();
  const connection = await getLocalDirectoryConnection(worldId);
  if (!connection) throw new Error("directory-not-selected");
  if (await directoryPermission(connection.handle, requestPermission) !== "granted") throw new Error("directory-permission-denied");
  assertWorld(worldId);
  await checkDirectoryOwner(connection.handle, worldId);
  return connection;
}

/** 对比浏览器工作区、上次清单基线、同步日志与本地文件，生成差异检查状态。 */
async function inspect(connection: LocalDirectoryConnection): Promise<InspectionState> {
  const worldId = connection.worldId;
  const revision = localWorkspaceRevision(worldId);
  const snapshot = await createWorkspaceSnapshot();
  assertWorld(worldId);
  if (revision !== localWorkspaceRevision(worldId)) throw new Error("workspace-changed");
  const files = filesFor(snapshot);
  const manifestText = await readLocalText(connection.handle, MANIFEST_PATH);
  let manifest: MirrorManifest | null = null;
  let baseline: MirrorRecord[] = [];
  if (manifestText !== null) {
    const parsed = JSON.parse(manifestText) as Partial<MirrorManifest> & { paths?: string[]; entries?: { id: string; path: string; hash: string }[] };
    if (parsed.version === 3) {
      if (parsed.worldId !== worldId || !Array.isArray(parsed.files) || !parsed.files.every(recordValid) || new Set(parsed.files.map((file) => file.path)).size !== parsed.files.length || typeof parsed.dataHash !== "string" || typeof parsed.generatedAt !== "string" || !Number.isFinite(Date.parse(parsed.generatedAt))) throw new Error("invalid-local-manifest");
      manifest = parsed as MirrorManifest;
      baseline = manifest.files;
    } else if (Array.isArray(parsed.paths) && parsed.paths.every((path) => typeof path === "string" && managedPath(path))) {
      baseline = parsed.paths.map((path) => ({ path, id: parsed.entries?.find((entry) => entry.path === path)?.id ?? path, kind: "generated", hash: parsed.entries?.find((entry) => entry.path === path)?.hash ?? null }));
    } else throw new Error("invalid-local-manifest");
  }
  const journalText = await readLocalText(connection.handle, JOURNAL_PATH);
  let journal: SyncJournal | null = null;
  if (journalText !== null) {
    const parsed = JSON.parse(journalText) as SyncJournal;
    if (parsed.worldId !== worldId || !Array.isArray(parsed.files) || !parsed.files.every(recordValid)) throw new Error("invalid-local-manifest");
    journal = parsed;
  }
  const paths = new Set([...files.map((file) => file.path), ...baseline.map((file) => file.path), ...(journal?.files.map((file) => file.path) ?? [])]);
  const local = new Map<string, string | null>();
  for (const path of paths) local.set(path, await readLocalText(connection.handle, path));
  const browser = new Map(files.map((file) => [file.path, file]));
  const bases = new Map(baseline.map((file) => [file.path, file]));
  // Recover checkpoints from an interrupted write only when the exact planned contents reached disk.
  for (const record of journal?.files ?? []) {
    const value = local.get(record.path) ?? null;
    if ((value === null ? null : contentHash(value)) === record.hash) bases.set(record.path, record);
  }
  const changes: LocalSyncChange[] = [];
  for (const path of paths) {
    const file = browser.get(path);
    const base = bases.get(path);
    const value = local.get(path) ?? null;
    const change = classifySyncChange({ id: file?.id ?? base?.id ?? path, path, baseHash: base?.hash ?? null, browserHash: file ? contentHash(file.content) : null, localHash: value === null ? null : contentHash(value) });
    const documentKind = file?.kind ?? base?.kind ?? "generated";
    let issue: LocalSyncChange["issue"];
    let canImport = false;
    if (change.kind === "local-only" || change.kind === "conflict") {
      if (value === null) issue = "missing";
      else if (documentKind === "generated") issue = "generated";
      else {
        try {
          if (documentKind === "entry") {
            const original = snapshot.data.entries.find((entry) => entry.id === change.id);
            if (!original) issue = "deleted-browser"; else { parseLocalEntry(value, original); canImport = true; }
          } else {
            const original = snapshot.data.manuscripts.nodes.find((node) => node.id === change.id);
            if (!original) issue = "deleted-browser"; else { parseLocalSection(value, original); canImport = true; }
          }
        } catch { issue = "invalid"; }
      }
    }
    const needsReview = change.kind === "local-only" || change.kind === "conflict";
    changes.push({ ...change, documentKind, canImport, issue, browserText: needsReview ? file?.content ?? null : undefined, localText: needsReview ? value : undefined });
  }
  assertWorld(worldId);
  const fingerprint = contentHash(JSON.stringify([worldId, snapshot.data, manifestText, journalText, [...local]]));
  return { files, local, manifest, snapshot, revision, inspection: { worldId, fingerprint, changes, summary: summarizeSyncChanges(changes), needsReview: changes.some((change) => change.kind === "local-only" || change.kind === "conflict") } };
}

let operationQueue: Promise<unknown> = Promise.resolve();
/** 使用串行队列与浏览器 Web Locks 互斥锁保护本地目录同步操作。 */
function withSyncLock<T>(operation: () => Promise<T>) {
  /** 在可用时申请跨标签页互斥锁后再执行操作。 */
  const run = () => typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request("world-studio-local-workspace", operation)
    : operation();
  const next = operationQueue.catch(() => undefined).then(run);
  operationQueue = next;
  return next;
}

/** 检查当前活跃世界与本地同步目录之间的文件差异及冲突情况。 */
export function inspectLocalWorkspaceDirectory(options: { requestPermission?: boolean } = {}) {
  const worldId = activeLocalWorldId();
  return withSyncLock(async () => {
    assertWorld(worldId);
    return (await inspect(await context(options.requestPermission ?? false))).inspection;
  });
}

/** 在锁保护下双向同步浏览器工作区与本地目录，存在未解决冲突或本地改动时抛出审查异常。 */
export function syncWorkspaceToLocalDirectory(options: { requestPermission?: boolean; fingerprint?: string; resolutions?: Record<string, LocalSyncResolution> } = {}) {
  const requestedWorldId = activeLocalWorldId();
  return withSyncLock(async () => {
    assertWorld(requestedWorldId);
    const connection = await context(options.requestPermission ?? false);
    const worldId = connection.worldId;
    await updateLocalSyncMetadata({ syncing: true, lastError: false }, worldId);
    try {
      const state = await inspect(connection);
      if (state.manifest && state.manifest.clientId !== SESSION_ID && Date.parse(state.manifest.generatedAt) >= SESSION_STARTED_AT && state.manifest.dataHash !== contentHash(JSON.stringify(state.snapshot.data))) throw new Error("workspace-updated-in-another-tab");
      if (options.fingerprint && state.inspection.fingerprint !== options.fingerprint) throw new LocalSyncReviewRequired(state.inspection);
      const inbound = state.inspection.changes.filter((change) => change.kind === "local-only" || change.kind === "conflict");
      if (inbound.some((change) => !options.resolutions?.[change.path] || (options.resolutions[change.path] !== "browser" && !change.canImport))) throw new LocalSyncReviewRequired(state.inspection);
      const imports = inbound.filter((change) => options.resolutions?.[change.path] !== "browser").map((change) => {
        const value = state.local.get(change.path)!;
        if (change.documentKind === "entry") {
          const original = state.snapshot.data.entries.find((entry) => entry.id === change.id)!;
          return { change, entry: parseLocalEntry(value!, original), section: null, node: null };
        }
        const node = state.snapshot.data.manuscripts.nodes.find((item) => item.id === change.id)!;
        return { change, entry: null, section: parseLocalSection(value!, node), node };
      });
      const dataHash = contentHash(JSON.stringify(state.snapshot.data));
      if (!inbound.length && state.manifest?.dataHash === dataHash && state.inspection.changes.every((change) => change.kind === "clean")) {
        await updateLocalSyncMetadata({ dirty: localWorkspaceRevision(worldId) !== state.revision, syncing: false, blocked: false, lastError: false, lastSyncedAt: state.manifest.generatedAt }, worldId);
        return { name: connection.handle.name, syncedAt: state.manifest.generatedAt, written: 0 };
      }
      const backup = await createWorkspaceBackup();
      await assertConnection(connection);
      if (localWorkspaceRevision(worldId) !== state.revision) throw new LocalSyncReviewRequired((await inspect(connection)).inspection);
      for (const [path, value] of state.local) if (await readLocalText(connection.handle, path) !== value) throw new LocalSyncReviewRequired((await inspect(connection)).inspection);
      const runId = `${new Date().toISOString().replace(/[:.]/gu, "-")}-${newLocalId()}`;
      if (inbound.length) {
        await writeLocalText(connection.handle, `.world-studio/recovery/${runId}/browser-backup.json`, serializeWorkspaceBackup(backup));
        for (const change of inbound) {
          const value = state.local.get(change.path);
          if (value !== null && value !== undefined) await writeLocalText(connection.handle, `.world-studio/recovery/${runId}/${change.path}`, value);
        }
      }
      await assertConnection(connection);
      if (localWorkspaceRevision(worldId) !== state.revision) throw new LocalSyncReviewRequired((await inspect(connection)).inspection);
      for (const item of imports) {
        if (item.entry) {
          const store = useEntryStore.getState();
          if (options.resolutions?.[item.change.path] === "both") store.createEntry({ title: `${item.entry.title} (local)`, type: item.entry.type, summary: item.entry.summary, content: item.entry.content, tags: item.entry.tags, properties: item.entry.properties, media: item.entry.media });
          else { store.createRevision(item.entry.id, store.entries.find((entry) => entry.id === item.entry!.id)!.content); store.updateEntry(item.entry.id, item.entry); }
        } else if (item.section && item.node) {
          const store = useManuscriptStore.getState();
          if (options.resolutions?.[item.change.path] === "both") {
            const copyId = store.createNode(item.node.manuscriptId, item.node.parentId, item.node.kind, `${item.section.title} (local)`);
            store.updateNode(copyId, { ...item.section, title: `${item.section.title} (local)`, povEntryId: item.node.povEntryId, characterEntryIds: item.node.characterEntryIds, locationEntryIds: item.node.locationEntryIds, timelineItemIds: item.node.timelineItemIds });
          } else store.updateNode(item.node.id, item.section);
        }
      }
      await flushWorkspacePersistence();
      const capturedRevision = localWorkspaceRevision(worldId);
      const finalBackup = imports.length ? await createWorkspaceBackup() : backup;
      await assertConnection(connection);
      if (capturedRevision !== localWorkspaceRevision(worldId)) throw new Error("workspace-changed");
      const files = filesFor(finalBackup);
      const nextPaths = new Set(files.map((file) => file.path));
      const removed = [...state.local.keys()].filter((path) => !nextPaths.has(path));
      for (const file of files) if (!state.local.has(file.path)) {
        const value = await readLocalText(connection.handle, file.path);
        if (value !== null) throw new Error("local-file-changed");
        state.local.set(file.path, null);
      }
      const journal: SyncJournal = { worldId, files: [...recordsFor(files), ...removed.map((path) => ({ path, id: path, kind: "generated" as const, hash: null }))] };
      await writeLocalText(connection.handle, JOURNAL_PATH, JSON.stringify(journal));
      const stamp = finalBackup.exportedAt;
      await writeLocalText(connection.handle, `.world-studio/backups/${stamp.replace(/[:.]/gu, "-")}--${newLocalId()}.json`, serializeWorkspaceBackup(finalBackup));
      let written = 0;
      for (const file of files) {
        await assertConnection(connection);
        const expected = state.local.get(file.path) ?? null;
        if (await readLocalText(connection.handle, file.path) !== expected) throw new Error("local-file-changed");
        if (file.content !== expected) { await writeLocalText(connection.handle, file.path, file.content, { expected, validate: () => assertConnection(connection) }); written += 1; }
      }
      for (const path of removed) {
        await assertConnection(connection);
        if (await readLocalText(connection.handle, path) !== state.local.get(path)) throw new Error("local-file-changed");
        await removeLocalFile(connection.handle, path);
      }
      await assertConnection(connection);
      await writeLocalText(connection.handle, ".world-studio/latest-backup.json", serializeWorkspaceBackup(finalBackup));
      await writeLocalText(connection.handle, ".world-studio/workspace.json", JSON.stringify({ format: "world-studio-local-workspace", version: 2, worldId }, null, 2));
      const manifest: MirrorManifest = { version: 3, worldId, clientId: SESSION_ID, generatedAt: stamp, dataHash: contentHash(JSON.stringify({ ...finalBackup.data, atlas: { ...finalBackup.data.atlas, images: [] }, assetLibrary: { ...finalBackup.data.assetLibrary, files: [] } })), files: recordsFor(files) };
      await writeLocalText(connection.handle, MANIFEST_PATH, JSON.stringify(manifest, null, 2));
      await removeLocalFile(connection.handle, JOURNAL_PATH);
      const snapshots = (await listLocalFiles(connection.handle, ".world-studio/backups")).filter((name) => /^\d{4}-\d{2}-\d{2}T[\dTZ-]+(?:--[a-f\d-]+)?\.json$/u.test(name)).sort().reverse();
      for (const name of snapshots.slice(connection.settings.snapshotLimit)) await removeLocalFile(connection.handle, `.world-studio/backups/${name}`);
      await updateLocalSyncMetadata({ dirty: capturedRevision !== localWorkspaceRevision(worldId), syncing: false, lastSyncedAt: stamp, lastError: false, blocked: false }, worldId);
      return { name: connection.handle.name, syncedAt: stamp, written };
    } catch (error) {
      await updateLocalSyncMetadata({ syncing: false, dirty: true, lastError: !(error instanceof LocalSyncReviewRequired), blocked: error instanceof LocalSyncReviewRequired }, worldId);
      throw error;
    }
  });
}
