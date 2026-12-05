import { deleteRecord, readRecord, STORE_STATE, writeRecord } from "../../shared/storage/database";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { useWorldStore } from "../world/stores/useWorldStore";
import { readLocalText } from "./localWorkspaceFileSystem";

export const LOCAL_SYNC_EVENT = "world-studio:local-sync-status";
const CONNECTION_PREFIX = "world-studio.local-workspace.v2:";
const LEGACY_HANDLE_KEY = "world-studio.local-workspace-directory.v1";
const LEGACY_METADATA_KEY = "world-studio.local-workspace-sync.v1";

type WritableDirectory = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
};
type PickerWindow = Window & { showDirectoryPicker?: (options: { id: string; mode: "readwrite" }) => Promise<FileSystemDirectoryHandle> };

export type LocalSyncSettings = { mode: "manual" | "auto"; delaySeconds: number; snapshotLimit: number };
export type LocalSyncMetadata = {
  dirty: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  lastError: boolean;
  blocked?: boolean;
};
export type LocalDirectoryConnection = { worldId: string; handle: WritableDirectory; settings: LocalSyncSettings; metadata: LocalSyncMetadata };
export type LocalDirectoryStatus =
  | { state: "unsupported" | "disconnected" }
  | { state: "permission-required" | "ready"; name: string };

export const DEFAULT_LOCAL_SETTINGS: LocalSyncSettings = { mode: "manual", delaySeconds: 30, snapshotLimit: 10 };
export const DEFAULT_LOCAL_METADATA: LocalSyncMetadata = { dirty: false, syncing: false, lastSyncedAt: null, lastError: false, blocked: false };
const runtimeSyncing = new Set<string>();
const queues = new Map<string, Promise<unknown>>();
const revisions = new Map<string, number>();

/** 获取当前活跃世界 ID。 */
export function activeLocalWorldId() { return useWorldRegistryStore.getState().activeWorldId; }
/** 获取指定世界的本地工作区内存变更版本号。 */
export function localWorkspaceRevision(worldId = activeLocalWorldId()) { return revisions.get(worldId) ?? 0; }
/** 派发本地同步状态变更自定义事件通知界面刷新。 */
export function emitLocalStatus() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LOCAL_SYNC_EVENT));
}
/** 递增指定世界的变更版本号并标记本地同步元数据为待同步。 */
export function markLocalWorkspaceChanged(worldId = activeLocalWorldId()) {
  if (!worldId) return;
  revisions.set(worldId, localWorkspaceRevision(worldId) + 1);
  void updateLocalSyncMetadata({ dirty: true, lastError: false }, worldId).catch(() => undefined);
}
/** 按世界 ID 串行执行针对同一本地目录连接的读写操作。 */
function serialize<T>(worldId: string, operation: () => Promise<T>): Promise<T> {
  const next = (queues.get(worldId) ?? Promise.resolve()).catch(() => undefined).then(operation);
  queues.set(worldId, next);
  return next;
}
/** 检测当前浏览器环境是否支持 File System Access 目录选择器。 */
export function supportsDirectoryAccess() {
  return typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";
}

/** 获取指定世界的本地目录连接，必要时为当前世界一次性认领旧版全局句柄。 */
export function getLocalDirectoryConnection(worldId = activeLocalWorldId()) {
  return serialize(worldId, async () => {
    if (!worldId) return null;
    const existing = await readRecord<LocalDirectoryConnection>(STORE_STATE, CONNECTION_PREFIX + worldId);
    if (existing) return existing;
    if (worldId !== activeLocalWorldId()) return null;
    const handle = await readRecord<WritableDirectory>(STORE_STATE, LEGACY_HANDLE_KEY);
    if (!handle) return null;
    const metadata = await readRecord<LocalSyncMetadata>(STORE_STATE, LEGACY_METADATA_KEY);
    const connection: LocalDirectoryConnection = { worldId, handle, settings: { ...DEFAULT_LOCAL_SETTINGS }, metadata: { ...DEFAULT_LOCAL_METADATA, ...metadata, syncing: false, dirty: true } };
    await writeRecord(STORE_STATE, CONNECTION_PREFIX + worldId, connection);
    await deleteRecord(STORE_STATE, LEGACY_HANDLE_KEY);
    await deleteRecord(STORE_STATE, LEGACY_METADATA_KEY);
    return connection;
  });
}

/** 读取指定世界的本地同步元数据（合并运行时 syncing 状态）。 */
export async function getLocalSyncMetadata(worldId = activeLocalWorldId()): Promise<LocalSyncMetadata> {
  const connection = await getLocalDirectoryConnection(worldId);
  return { ...DEFAULT_LOCAL_METADATA, ...connection?.metadata, syncing: runtimeSyncing.has(worldId) };
}
/** 更新指定世界的本地同步元数据并触发状态广播。 */
export async function updateLocalSyncMetadata(patch: Partial<LocalSyncMetadata>, worldId = activeLocalWorldId()) {
  await getLocalDirectoryConnection(worldId);
  return serialize(worldId, async () => {
    const connection = await readRecord<LocalDirectoryConnection>(STORE_STATE, CONNECTION_PREFIX + worldId);
    if (patch.syncing !== undefined) {
      if (patch.syncing) runtimeSyncing.add(worldId); else runtimeSyncing.delete(worldId);
    }
    const metadata = { ...DEFAULT_LOCAL_METADATA, ...connection?.metadata, ...patch, syncing: false };
    if (connection) await writeRecord(STORE_STATE, CONNECTION_PREFIX + worldId, { ...connection, metadata });
    emitLocalStatus();
    return { ...metadata, syncing: runtimeSyncing.has(worldId) };
  });
}
/** 读取指定世界的本地同步设置，未配置时返回默认值。 */
export async function getLocalSyncSettings(worldId = activeLocalWorldId()) {
  return (await getLocalDirectoryConnection(worldId))?.settings ?? { ...DEFAULT_LOCAL_SETTINGS };
}
/** 校验并更新指定世界的本地同步设置。 */
export async function updateLocalSyncSettings(patch: Partial<LocalSyncSettings>, worldId = activeLocalWorldId()) {
  await getLocalDirectoryConnection(worldId);
  await serialize(worldId, async () => {
    const connection = await readRecord<LocalDirectoryConnection>(STORE_STATE, CONNECTION_PREFIX + worldId);
    if (!connection) throw new Error("directory-not-selected");
    const settings = { ...connection.settings, ...patch };
    if (!["manual", "auto"].includes(settings.mode) || !Number.isInteger(settings.delaySeconds) || settings.delaySeconds < 5 || settings.delaySeconds > 600 || !Number.isInteger(settings.snapshotLimit) || settings.snapshotLimit < 1 || settings.snapshotLimit > 100) throw new Error("invalid-sync-settings");
    await writeRecord(STORE_STATE, CONNECTION_PREFIX + worldId, { ...connection, settings });
    emitLocalStatus();
  });
}
/** 查询并在允许时向用户请求目录句柄的读写权限。 */
export async function directoryPermission(handle: WritableDirectory, request: boolean) {
  const permission = await handle.queryPermission({ mode: "readwrite" });
  return permission === "granted" || !request ? permission : handle.requestPermission({ mode: "readwrite" });
}
/** 获取指定世界关联本地目录的当前可用性与权限状态。 */
export async function getLocalDirectoryStatus(worldId = activeLocalWorldId()): Promise<LocalDirectoryStatus> {
  if (!supportsDirectoryAccess()) return { state: "unsupported" };
  const connection = await getLocalDirectoryConnection(worldId);
  if (!connection) return { state: "disconnected" };
  return { state: await directoryPermission(connection.handle, false) === "granted" ? "ready" : "permission-required", name: connection.handle.name };
}
/** 校验目标本地目录是否归属于当前世界，防止误绑定其他世界目录。 */
export async function checkDirectoryOwner(handle: FileSystemDirectoryHandle, worldId: string) {
  const marker = await readLocalText(handle, ".world-studio/workspace.json");
  if (marker !== null) {
    const owner = JSON.parse(marker) as { format?: string; worldId?: string };
    if (owner.format !== "world-studio-local-workspace" || owner.worldId !== worldId) throw new Error("directory-world-mismatch");
  } else {
    const legacy = await readLocalText(handle, "world.json");
    if (legacy !== null) {
      const owner = JSON.parse(legacy) as { world?: { createdAt?: string } };
      if (owner.world?.createdAt !== useWorldStore.getState().profile.createdAt) throw new Error("directory-world-mismatch");
    }
  }
}
/** 弹出系统目录选择器并将所选目录绑定到当前活跃世界。 */
export async function chooseLocalWorkspaceDirectory() {
  const worldId = activeLocalWorldId();
  if (!worldId || !supportsDirectoryAccess()) throw new Error("directory-access-unsupported");
  // The picker must run before any awaited storage access to retain user activation.
  const handle = await (window as PickerWindow).showDirectoryPicker!({ id: "world-studio-workspace", mode: "readwrite" }) as WritableDirectory;
  if (await directoryPermission(handle, true) !== "granted") throw new Error("directory-permission-denied");
  if (activeLocalWorldId() !== worldId) throw new Error("workspace-changed");
  await checkDirectoryOwner(handle, worldId);
  for (const world of useWorldRegistryStore.getState().worlds) {
    if (world.id === worldId) continue;
    const other = await readRecord<LocalDirectoryConnection>(STORE_STATE, CONNECTION_PREFIX + world.id);
    if (other && await other.handle.isSameEntry(handle)) throw new Error("directory-world-mismatch");
  }
  await serialize(worldId, async () => {
    if (runtimeSyncing.has(worldId)) throw new Error("sync-in-progress");
    const old = await readRecord<LocalDirectoryConnection>(STORE_STATE, CONNECTION_PREFIX + worldId);
    const same = old && await old.handle.isSameEntry(handle);
    await writeRecord(STORE_STATE, CONNECTION_PREFIX + worldId, { worldId, handle, settings: old?.settings ?? { ...DEFAULT_LOCAL_SETTINGS }, metadata: same ? old.metadata : { ...DEFAULT_LOCAL_METADATA, dirty: true } });
    emitLocalStatus();
  });
  return { state: "ready", name: handle.name } as const;
}
/** 解除指定世界与本地目录的连接绑定。 */
export async function disconnectLocalWorkspaceDirectory(worldId = activeLocalWorldId()) {
  await serialize(worldId, async () => {
    if (runtimeSyncing.has(worldId)) throw new Error("sync-in-progress");
    await deleteRecord(STORE_STATE, CONNECTION_PREFIX + worldId);
    emitLocalStatus();
  });
}
/** 重新向用户请求已绑定本地目录的读写权限。 */
export async function reconnectLocalWorkspaceDirectory() {
  const connection = await getLocalDirectoryConnection();
  if (!connection || await directoryPermission(connection.handle, true) !== "granted") throw new Error("directory-permission-denied");
  emitLocalStatus();
}
