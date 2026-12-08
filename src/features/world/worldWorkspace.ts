import { useGraphSettingsStore } from "../graph/stores/useGraphSettingsStore";
import { WORKSPACE_BACKUP_VERSION, createWorkspaceSnapshot, remapWorkspaceBackupWorld, restoreWorkspaceBackup, restoreWorkspaceSnapshot, type WorkspaceBackup } from "../settings/workspaceBackup";
import { stageWorldRegistry, useWorldRegistryStore, type WorldRecord } from "./stores/useWorldRegistryStore";
import { useWorldStore } from "./stores/useWorldStore";
import { deleteWorldWorkspace, loadWorldWorkspace, saveWorldWorkspace } from "./workspaceStorage";
import { flushWorkspacePersistence, hydrateWorkspaceStores } from "./hydrateWorkspaceStores";
import { removeAssetFile } from "../assets/assetStorage";
import { removeMapImage } from "../map/utils/mapImageStorage";
import {
  isAssetReferencedByStoredWorld,
  isMapImageReferencedByStoredWorld,
} from "./worldResourceReferences";
import { DEFAULT_TIMELINE_LANES, DEFAULT_WORLD_YEAR_FORMAT } from "../timeline/timelineModel";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { getActiveManuscript, getManuscriptWorldIds } from "../manuscript/manuscriptWorlds";
import { withWorldWorkspaceTransition } from "./workspaceActivity";

/** 生成带指定前缀的唯一标识符。 */
function id(prefix: string) {
  return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
}

/** 构造包含创建与更新时间戳的世界注册表记录。 */
function record(idValue: string, name: string, description: string): WorldRecord {
  const now = new Date().toISOString();
  return { id: idValue, name, description, createdAt: now, updatedAt: now };
}

/** 为新创建的世界生成空白工作区快照备份结构。 */
function blankBackup(world: WorldRecord): WorkspaceBackup {
  const mapId = id("map");
  const graph = useGraphSettingsStore.getState();
  return {
    format: "world-studio-backup",
    version: WORKSPACE_BACKUP_VERSION,
    storage: "snapshot",
    exportedAt: new Date().toISOString(),
    data: {
      world: { name: world.name, description: world.description, createdAt: world.createdAt, updatedAt: world.updatedAt },
      entries: [], revisions: [], relationships: [],
      manuscripts: { items: [], nodes: [], activeManuscriptByWorld: {}, activeNodeByManuscript: {} },
      timeline: {
        items: [],
        eras: [],
        lanes: DEFAULT_TIMELINE_LANES.map((lane) => ({ ...lane })),
        yearFormat: { ...DEFAULT_WORLD_YEAR_FORMAT },
        viewport: { centerYear: 0, yearsPerScreen: 500 },
      },
      atlas: { maps: [{ id: mapId, name: world.name, scale: "World", description: "", createdAt: world.createdAt }], activeMapId: mapId, layers: [{ id: id("layer"), mapId, name: "Places", color: "#986e36", visible: true }], markers: [], connections: [], images: [] },
      assetLibrary: { items: [], files: [] },
      canvas: { cards: [], connections: [], viewport: { zoom: 1 } },
      graphSettings: {
        visibleTypes: graph.visibleTypes,
        showSecrets: graph.showSecrets,
        showOrphans: graph.showOrphans,
        nodeRepulsion: graph.nodeRepulsion,
        linkDistance: graph.linkDistance,
        linkElasticity: graph.linkElasticity,
        centerGravity: graph.centerGravity,
        animationDuration: graph.animationDuration,
        groups: graph.groups,
      },
    },
  };
}

/** 恢复已存储的世界工作区状态，并根据选项决定保留或合并手稿数据。 */
async function restoreStoredWorkspace(
  workspace: WorkspaceBackup,
  worldId: string,
  options: { mergePortableManuscripts?: boolean } = {},
) {
  // Manuscripts belong to the writing project, not to an individual reference
  // world. World snapshots still carry them for portable backups, but switching
  // worlds must never replace a manuscript that is already open locally.
  const manuscriptState = useManuscriptStore.getState();
  const existingManuscripts = {
    manuscripts: manuscriptState.manuscripts,
    nodes: manuscriptState.nodes,
    activeManuscriptId: manuscriptState.activeManuscriptId,
    activeManuscriptByWorld: manuscriptState.activeManuscriptByWorld,
    activeNodeByManuscript: manuscriptState.activeNodeByManuscript,
  };
  const localWorkspace = remapWorkspaceBackupWorld(workspace, worldId);
  if (localWorkspace.storage === "snapshot") {
    restoreWorkspaceSnapshot(localWorkspace);
  } else {
    const containsPortableFiles =
      localWorkspace.data.atlas.images.length > 0 ||
      localWorkspace.data.assetLibrary.files.length > 0;
    if (containsPortableFiles) await restoreWorkspaceBackup(localWorkspace, { targetWorldId: worldId });
    else restoreWorkspaceSnapshot(localWorkspace);
  }
  const restoredManuscriptState = useManuscriptStore.getState();
  const portableManuscripts = {
    items: restoredManuscriptState.manuscripts,
    nodes: restoredManuscriptState.nodes,
    activeManuscriptByWorld: restoredManuscriptState.activeManuscriptByWorld,
    activeNodeByManuscript: restoredManuscriptState.activeNodeByManuscript,
  };
  if (!options.mergePortableManuscripts) {
    useManuscriptStore.setState(existingManuscripts);
    return;
  }

  const manuscriptIds = new Set(existingManuscripts.manuscripts.map((item) => item.id));
  const manuscripts = [
    ...existingManuscripts.manuscripts,
    ...portableManuscripts.items.filter((item) => !manuscriptIds.has(item.id)),
  ];
  const nodeIds = new Set(existingManuscripts.nodes.map((item) => item.id));
  const nodes = [
    ...existingManuscripts.nodes,
    ...portableManuscripts.nodes.filter((item) => !nodeIds.has(item.id)),
  ];
  const preferredManuscriptId =
    portableManuscripts.activeManuscriptByWorld[worldId] ??
    portableManuscripts.items[0]?.id;
  useManuscriptStore.setState({
    manuscripts,
    nodes,
    activeManuscriptId: existingManuscripts.activeManuscriptId || preferredManuscriptId || "",
    activeManuscriptByWorld: {
      ...existingManuscripts.activeManuscriptByWorld,
      ...(preferredManuscriptId ? { [worldId]: preferredManuscriptId } : {}),
    },
    activeNodeByManuscript: {
      ...existingManuscripts.activeNodeByManuscript,
      ...portableManuscripts.activeNodeByManuscript,
    },
  });
}

/** 初始化世界注册表并确保当前活跃世界拥有已保存的工作区快照。 */
export async function initializeWorldRegistry() {
  await hydrateWorkspaceStores();
  const registry = useWorldRegistryStore.getState();
  let current = registry.worlds.find((world) => world.id === registry.activeWorldId);
  if (!current) current = registry.worlds.find((world) => !world.archived) ?? registry.worlds[0];
  if (!current) return;
  if (current.id !== registry.activeWorldId) registry.setActive(current.id);
  if (!(await loadWorldWorkspace(current.id)))
    await saveWorldWorkspace(current.id, await createWorkspaceSnapshot());
}

/** 将当前活跃世界的状态同步到注册表并持久化工作区快照。 */
export async function saveActiveWorld() {
  await hydrateWorkspaceStores();
  const registry = useWorldRegistryStore.getState();
  if (!registry.worlds.some((world) => world.id === registry.activeWorldId)) return;
  const profile = useWorldStore.getState().profile;
  registry.upsert({ id: registry.activeWorldId, ...profile });
  await saveWorldWorkspace(registry.activeWorldId, await createWorkspaceSnapshot());
  await flushWorkspacePersistence();
}

/** 在工作区过渡队列中切换到指定 ID 的世界。 */
export function switchWorld(targetId: string) {
  return withWorldWorkspaceTransition(() => switchWorldData(targetId));
}
/** 执行切换世界的数据保存、目标加载、持久化刷盘与失败回滚逻辑。 */
async function switchWorldData(targetId: string) {
  await hydrateWorkspaceStores();
  const registry = useWorldRegistryStore.getState();
  if (targetId === registry.activeWorldId) return;
  const backup = await loadWorldWorkspace(targetId);
  if (!backup) throw new Error("World workspace not found");
  await saveActiveWorld();
  const recovery = await captureWorkspaceRecovery();
  try {
    await restoreStoredWorkspace(backup, targetId);
    await flushWorkspacePersistence();
    if (backup.storage !== "snapshot") {
      await saveWorldWorkspace(targetId, await createWorkspaceSnapshot());
    }
    const worlds = useWorldRegistryStore.getState().worlds.map((world) =>
      world.id === targetId ? { ...world, updatedAt: new Date().toISOString() } : world,
    );
    await stageWorldRegistry(worlds, targetId);
    useWorldRegistryStore.getState().replace(worlds, targetId);
  } catch (error) {
    await recovery();
    throw error;
  }
}

/** 捕获当前内存工作区与手稿状态，返回用于异常回滚的恢复函数。 */
async function captureWorkspaceRecovery() {
  const snapshot = await createWorkspaceSnapshot();
  const registry = useWorldRegistryStore.getState();
  const state = useManuscriptStore.getState();
  // Snapshot export sanitizes references against one world's entries. Preserve
  // the complete writing project when rolling back a failed world operation.
  const manuscripts = {
    manuscripts: state.manuscripts,
    nodes: state.nodes,
    activeManuscriptId: state.activeManuscriptId,
    activeManuscriptByWorld: state.activeManuscriptByWorld,
    activeNodeByManuscript: state.activeNodeByManuscript,
  };
  return async () => {
    restoreWorkspaceSnapshot(snapshot);
    useManuscriptStore.setState(manuscripts);
    useWorldRegistryStore.getState().replace(registry.worlds, registry.activeWorldId);
    // Restore memory even when storage is still unavailable, and attempt every
    // compensating write without replacing the original failure.
    await Promise.allSettled([
      flushWorkspacePersistence(),
      stageWorldRegistry(registry.worlds, registry.activeWorldId),
    ]);
  };
}

/** 创建新的空白世界并切换为当前活跃世界，同时默认将其纳入当前活动书稿的世界集合。 */
export async function createWorld(
  name: string,
  description: string,
  options: { linkToActiveManuscript?: boolean } = {},
) {
  await hydrateWorkspaceStores();
  const manuscriptState = useManuscriptStore.getState();
  const activeBefore = getActiveManuscript(
    manuscriptState.manuscripts,
    manuscriptState.activeManuscriptId,
    manuscriptState.activeManuscriptByWorld,
    useWorldRegistryStore.getState().activeWorldId,
  );
  const world = record(id("world"), name.trim(), description.trim());
  await saveWorldWorkspace(world.id, blankBackup(world));
  useWorldRegistryStore.getState().upsert(world);
  await switchWorld(world.id);
  if (options.linkToActiveManuscript !== false && activeBefore) {
    useManuscriptStore.getState().linkWorldToManuscript(activeBefore.id, world.id);
    await flushWorkspacePersistence();
  }
  return world.id;
}

/** 切换当前活跃书稿；若当前活跃世界不属于目标书稿，自动切换至该书稿关联的首个可用世界。 */
export async function switchManuscript(manuscriptId: string) {
  await hydrateWorkspaceStores();
  const manuscriptState = useManuscriptStore.getState();
  const target = manuscriptState.manuscripts.find((item) => item.id === manuscriptId);
  if (!target) return;
  manuscriptState.setCurrentManuscript(manuscriptId);
  const registry = useWorldRegistryStore.getState();
  const linkedWorldIds = getManuscriptWorldIds(target);
  if (linkedWorldIds.length && !linkedWorldIds.includes(registry.activeWorldId)) {
    const nextWorld = registry.worlds.find((item) => linkedWorldIds.includes(item.id) && !item.archived)
      ?? registry.worlds.find((item) => linkedWorldIds.includes(item.id));
    if (nextWorld) {
      await switchWorld(nextWorld.id);
    }
  }
}

/** 在工作区过渡队列中根据单世界备份创建并激活新世界。 */
export function createWorldFromBackup(backup: WorkspaceBackup) {
  return withWorldWorkspaceTransition(() => createWorldFromBackupData(backup));
}
/** 从备份恢复数据创建新世界工作区并处理失败回滚清理。 */
async function createWorldFromBackupData(backup: WorkspaceBackup) {
  await hydrateWorkspaceStores();
  await saveActiveWorld();
  const profile = backup.data.world;
  const world = record(id("world"), profile.name.trim(), profile.description.trim());
  const recovery = await captureWorkspaceRecovery();
  try {
    await restoreStoredWorkspace(backup, world.id, { mergePortableManuscripts: true });
    await saveWorldWorkspace(world.id, await createWorkspaceSnapshot());
    await flushWorkspacePersistence();
    const worlds = [...useWorldRegistryStore.getState().worlds, world];
    await stageWorldRegistry(worlds, world.id);
    useWorldRegistryStore.getState().replace(worlds, world.id);
    return world.id;
  } catch (error) {
    await recovery();
    await deleteWorldWorkspace(world.id).catch(() => undefined);
    throw error;
  }
}

/** 复制指定世界的工作区与记录并追加到注册表。 */
export async function duplicateWorld(worldId: string, copySuffix = "Copy") {
  await saveActiveWorld();
  const source = await loadWorldWorkspace(worldId);
  const sourceRecord = useWorldRegistryStore.getState().worlds.find((world) => world.id === worldId);
  if (!source || !sourceRecord) throw new Error("World workspace not found");
  const copy = record(id("world"), `${sourceRecord.name} ${copySuffix}`, sourceRecord.description);
  const workspace = structuredClone(source);
  workspace.exportedAt = new Date().toISOString();
  workspace.data.world = { name: copy.name, description: copy.description, createdAt: copy.createdAt, updatedAt: copy.updatedAt };
  await saveWorldWorkspace(copy.id, remapWorkspaceBackupWorld(workspace, copy.id));
  const registry = useWorldRegistryStore.getState();
  const worlds = [...registry.worlds, copy];
  await stageWorldRegistry(worlds, registry.activeWorldId);
  useWorldRegistryStore.getState().replace(worlds, registry.activeWorldId);
  return copy.id;
}

/** 切换非活跃世界的归档状态并更新注册表。 */
export async function setWorldArchived(worldId: string, archived: boolean) {
  const registry = useWorldRegistryStore.getState();
  const world = registry.worlds.find((item) => item.id === worldId);
  if (!world || world.id === registry.activeWorldId) return false;
  const worlds = registry.worlds.map((item) => item.id === worldId
    ? { ...item, archived, updatedAt: new Date().toISOString() }
    : item);
  await stageWorldRegistry(worlds, registry.activeWorldId);
  useWorldRegistryStore.getState().replace(worlds, registry.activeWorldId);
  return true;
}

/** 在工作区过渡队列中删除指定世界及其关联资源。 */
export function deleteWorld(worldId: string) {
  return withWorldWorkspaceTransition(() => deleteWorldData(worldId));
}
/** 删除世界工作区，若为活跃世界则自动切换并清理未被引用的资源文件。 */
async function deleteWorldData(worldId: string) {
  await hydrateWorkspaceStores();
  const registry = useWorldRegistryStore.getState();
  if (!registry.worlds.some((world) => world.id === worldId)) return false;
  const deletedWorkspace = await loadWorldWorkspace(worldId);
  const recovery = await captureWorkspaceRecovery();
  let nextActiveId = registry.activeWorldId;
  try {
    if (worldId === registry.activeWorldId) {
      const target = registry.worlds.find((world) => world.id !== worldId && !world.archived)
        ?? registry.worlds.find((world) => world.id !== worldId);
      if (target) {
        const backup = await loadWorldWorkspace(target.id);
        if (!backup) return false;
        await restoreStoredWorkspace(backup, target.id);
        nextActiveId = target.id;
      } else {
        nextActiveId = "";
      }
    }
    await flushWorkspacePersistence();
    useManuscriptStore.getState().removeWorldFromAllManuscripts(worldId);
    await flushWorkspacePersistence();
    const worlds = useWorldRegistryStore.getState().worlds.filter((world) => world.id !== worldId);
    await stageWorldRegistry(worlds, nextActiveId);
    useWorldRegistryStore.getState().replace(worlds, nextActiveId);
    await deleteWorldWorkspace(worldId);
  } catch (error) {
    if (deletedWorkspace) await saveWorldWorkspace(worldId, deletedWorkspace).catch(() => undefined);
    await recovery();
    throw error;
  }
  if (deletedWorkspace) {
    for (const asset of deletedWorkspace.data.assetLibrary.items) {
      if (!await isAssetReferencedByStoredWorld(asset.id)) await removeAssetFile(asset.id);
    }
    for (const map of deletedWorkspace.data.atlas.maps) {
      if (!await isMapImageReferencedByStoredWorld(map.id)) await removeMapImage(map.id);
    }
  }
  return true;
}
