import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import type { Manuscript, ManuscriptNode } from "../manuscript/types";
import {
  createWorkspaceBackup,
  parseWorkspaceBackup,
  restoreWorkspaceBackup,
  restoreWorkspaceSnapshot,
  sanitizeWorkspaceData,
  validateWorkspaceBackupObject,
  type WorkspaceBackup,
  type WorkspaceBackupData,
} from "../settings/workspaceBackup";
import { stageWorldRegistry, useWorldRegistryStore, type WorldRecord } from "./stores/useWorldRegistryStore";
import { saveActiveWorld, switchWorld } from "./worldWorkspace";
import { deleteWorldWorkspace, loadWorldWorkspace, saveWorldWorkspace } from "./workspaceStorage";
import { flushWorkspacePersistence } from "./hydrateWorkspaceStores";

export const MULTI_WORLD_BACKUP_FORMAT = "world-studio-multiworld-backup";
export const MULTI_WORLD_BACKUP_VERSION = 1;
export const MAX_MULTI_WORLD_COUNT = 100;

export type MultiWorldImportMode = "merge" | "replace";

export type SharedManuscriptsBackup = WorkspaceBackupData["manuscripts"];

export type MultiWorldBackup = {
  format: typeof MULTI_WORLD_BACKUP_FORMAT;
  version: typeof MULTI_WORLD_BACKUP_VERSION;
  exportedAt: string;
  activeWorldId: string;
  worlds: Array<{ record: WorldRecord; workspace: WorkspaceBackup }>;
  sharedManuscripts?: SharedManuscriptsBackup;
};

/** 按对象 id 去重并保留首次出现的顺序。 */
function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/** 对字符串数组去重。 */
function dedupeStrings(values: string[]): string[] {
  return [...new Set(values)];
}

/** 汇总所有世界工作区中的词条与时间线条目作为跨世界引用并集。 */
function collectUnionReferences(worlds: Array<{ workspace: WorkspaceBackup }>) {
  return {
    entries: dedupeById(worlds.flatMap((item) => item.workspace.data.entries)),
    timelineItems: dedupeById(worlds.flatMap((item) => item.workspace.data.timeline.items)),
  };
}

/** 校验多世界备份中的共享手稿结构与引用合法性。 */
function validateSharedManuscripts(
  sharedManuscripts: unknown,
  worlds: Array<{ record: WorldRecord; workspace: WorkspaceBackup }>,
): SharedManuscriptsBackup {
  if (!sharedManuscripts || typeof sharedManuscripts !== "object" || Array.isArray(sharedManuscripts)) {
    throw new Error("invalid-data");
  }
  const { entries, timelineItems } = collectUnionReferences(worlds);
  const template = worlds[0].workspace;
  const validated = validateWorkspaceBackupObject({
    ...template,
    data: {
      ...template.data,
      entries,
      timeline: { ...template.data.timeline, items: timelineItems },
      manuscripts: sharedManuscripts,
    },
  });
  return validated.data.manuscripts;
}

/** 从不含顶层共享手稿字段的旧版多世界备份中合成共享手稿数据。 */
function synthesizeLegacySharedManuscripts(
  worlds: Array<{ record: WorldRecord; workspace: WorkspaceBackup }>,
  idMap: Map<string, string>,
): SharedManuscriptsBackup {
  const itemsById = new Map<string, Manuscript>();
  const nodesById = new Map<string, ManuscriptNode>();
  const activeManuscriptByWorld: Record<string, string> = {};
  const activeNodeByManuscript: Record<string, string> = {};

  for (const item of worlds) {
    const m = item.workspace.data.manuscripts;
    for (const manuscript of m.items) {
      if (!itemsById.has(manuscript.id)) {
        itemsById.set(manuscript.id, {
          ...structuredClone(manuscript),
          worldId: idMap.get(manuscript.worldId) ?? item.record.id,
        });
      }
    }
    for (const node of m.nodes) {
      const existing = nodesById.get(node.id);
      if (!existing) {
        nodesById.set(node.id, structuredClone(node));
      } else {
        existing.povEntryId = existing.povEntryId ?? node.povEntryId;
        existing.characterEntryIds = dedupeStrings([...existing.characterEntryIds, ...node.characterEntryIds]);
        existing.locationEntryIds = dedupeStrings([...existing.locationEntryIds, ...node.locationEntryIds]);
        existing.timelineItemIds = dedupeStrings([...existing.timelineItemIds, ...node.timelineItemIds]);
      }
    }
    for (const [oldWorldId, manuscriptId] of Object.entries(m.activeManuscriptByWorld)) {
      const mappedWorldId = idMap.get(oldWorldId) ?? item.record.id;
      if (!activeManuscriptByWorld[mappedWorldId]) activeManuscriptByWorld[mappedWorldId] = manuscriptId;
    }
    for (const [manuscriptId, nodeId] of Object.entries(m.activeNodeByManuscript)) {
      if (!activeNodeByManuscript[manuscriptId]) activeNodeByManuscript[manuscriptId] = nodeId;
    }
  }

  return {
    items: [...itemsById.values()],
    nodes: [...nodesById.values()],
    activeManuscriptByWorld,
    activeNodeByManuscript,
  };
}

/** 将导入的共享手稿数据合并到现有手稿集合，并为冲突 ID 重新分配本地标识符。 */
function mergeManuscriptsIntoExisting(
  existing: SharedManuscriptsBackup,
  incoming: SharedManuscriptsBackup,
): SharedManuscriptsBackup {
  const existingManuscriptIds = new Set(existing.items.map((item) => item.id));
  const existingNodeIds = new Set(existing.nodes.map((node) => node.id));
  const manuscriptIdMap = new Map<string, string>();
  const nodeIdMap = new Map<string, string>();

  const nextItems = incoming.items.map((manuscript) => {
    let nextId = manuscript.id;
    if (existingManuscriptIds.has(nextId)) {
      nextId = `ms-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
    }
    existingManuscriptIds.add(nextId);
    manuscriptIdMap.set(manuscript.id, nextId);
    return { ...structuredClone(manuscript), id: nextId };
  });

  for (const node of incoming.nodes) {
    let nextId = node.id;
    if (existingNodeIds.has(nextId)) {
      nextId = `node-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
    }
    existingNodeIds.add(nextId);
    nodeIdMap.set(node.id, nextId);
  }

  const nextNodes = incoming.nodes.map((node) => ({
    ...structuredClone(node),
    id: nodeIdMap.get(node.id) ?? node.id,
    manuscriptId: manuscriptIdMap.get(node.manuscriptId) ?? node.manuscriptId,
    parentId: node.parentId ? (nodeIdMap.get(node.parentId) ?? node.parentId) : null,
  }));

  const activeManuscriptByWorld = { ...existing.activeManuscriptByWorld };
  for (const [worldId, manuscriptId] of Object.entries(incoming.activeManuscriptByWorld)) {
    activeManuscriptByWorld[worldId] = manuscriptIdMap.get(manuscriptId) ?? manuscriptId;
  }

  const activeNodeByManuscript = { ...existing.activeNodeByManuscript };
  for (const [manuscriptId, nodeId] of Object.entries(incoming.activeNodeByManuscript)) {
    activeNodeByManuscript[manuscriptIdMap.get(manuscriptId) ?? manuscriptId] = nodeIdMap.get(nodeId) ?? nodeId;
  }

  return {
    items: [...existing.items, ...nextItems],
    nodes: [...existing.nodes, ...nextNodes],
    activeManuscriptByWorld,
    activeNodeByManuscript,
  };
}

/** 遍历所有已注册世界并打包导出包含共享手稿的多世界备份对象。 */
export async function createMultiWorldBackup(): Promise<MultiWorldBackup> {
  await saveActiveWorld();
  const manuscriptState = useManuscriptStore.getState();
  const rawManuscripts: SharedManuscriptsBackup = {
    items: structuredClone(manuscriptState.manuscripts),
    nodes: structuredClone(manuscriptState.nodes),
    activeManuscriptId: manuscriptState.activeManuscriptId,
    activeManuscriptByWorld: { ...manuscriptState.activeManuscriptByWorld },
    activeNodeByManuscript: { ...manuscriptState.activeNodeByManuscript },
  };

  const registry = useWorldRegistryStore.getState();
  const originalWorldId = registry.activeWorldId;
  const worlds: Array<{ record: WorldRecord; workspace: WorkspaceBackup }> = [];
  try {
    for (const record of registry.worlds) {
      if (useWorldRegistryStore.getState().activeWorldId !== record.id) {
        await switchWorld(record.id);
      }
      worlds.push({ record, workspace: await createWorkspaceBackup() });
    }
  } finally {
    if (useWorldRegistryStore.getState().activeWorldId !== originalWorldId) {
      await switchWorld(originalWorldId);
    }
  }

  let sharedManuscripts: SharedManuscriptsBackup = rawManuscripts;
  if (worlds.length) {
    const { entries, timelineItems } = collectUnionReferences(worlds);
    const sanitized = sanitizeWorkspaceData(
      {
        ...worlds[0].workspace.data,
        entries,
        timeline: { ...worlds[0].workspace.data.timeline, items: timelineItems },
        manuscripts: rawManuscripts,
      },
      { preserveExternalAssetFiles: true },
    );
    sharedManuscripts = sanitized.manuscripts;
  }

  return {
    format: MULTI_WORLD_BACKUP_FORMAT,
    version: MULTI_WORLD_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    activeWorldId: originalWorldId,
    worlds,
    sharedManuscripts,
  };
}

/** 解析并校验多世界备份 JSON 字符串。 */
export function parseMultiWorldBackup(text: string): MultiWorldBackup {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error("invalid-json"); }
  if (!value || typeof value !== "object") throw new Error("invalid-data");
  const candidate = value as Partial<MultiWorldBackup>;
  if (candidate.format !== MULTI_WORLD_BACKUP_FORMAT || candidate.version !== MULTI_WORLD_BACKUP_VERSION || !Array.isArray(candidate.worlds) || !candidate.worlds.length) throw new Error("invalid-format");
  if (candidate.worlds.length > MAX_MULTI_WORLD_COUNT) throw new Error("too-many-worlds");
  const ids = new Set<string>();
  candidate.worlds.forEach((item) => {
    if (!item?.record || typeof item.record.id !== "string" || !item.record.id || ids.has(item.record.id) || typeof item.record.name !== "string") throw new Error("invalid-world");
    ids.add(item.record.id);
  });
  const worlds = candidate.worlds.map((item) => {
    const workspace = parseWorkspaceBackup(JSON.stringify(item.workspace));
    return {
      record: {
        id: item.record.id,
        name: workspace.data.world.name,
        description: workspace.data.world.description,
        createdAt: workspace.data.world.createdAt,
        updatedAt: workspace.data.world.updatedAt,
        ...(item.record.archived === true ? { archived: true } : {}),
      },
      workspace,
    };
  });
  const sharedManuscripts = candidate.sharedManuscripts !== undefined
    ? validateSharedManuscripts(candidate.sharedManuscripts, worlds)
    : undefined;
  const activeWorldId = typeof candidate.activeWorldId === "string" && ids.has(candidate.activeWorldId) ? candidate.activeWorldId : worlds[0].record.id;
  return {
    format: MULTI_WORLD_BACKUP_FORMAT,
    version: MULTI_WORLD_BACKUP_VERSION,
    exportedAt: typeof candidate.exportedAt === "string" ? candidate.exportedAt : new Date().toISOString(),
    activeWorldId,
    worlds,
    ...(sharedManuscripts ? { sharedManuscripts } : {}),
  };
}

/** 生成新的本地世界唯一标识符。 */
function newWorldId() {
  return `world-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
}

/** 为每个导入的世界分配新的本地 ID，避免外部 ID 覆盖已有工作区。 */
export function prepareMultiWorldImport(backup: MultiWorldBackup) {
  const idMap = new Map<string, string>();
  const worlds = backup.worlds.map((item) => {
    const id = newWorldId();
    idMap.set(item.record.id, id);
    const profile = item.workspace.data.world;
    return {
      record: {
        ...item.record,
        id,
        name: profile.name,
        description: profile.description,
      },
      workspace: structuredClone(item.workspace),
    };
  });
  const activeWorldId = idMap.get(backup.activeWorldId) ?? worlds[0].record.id;
  const sharedManuscripts: SharedManuscriptsBackup = backup.sharedManuscripts
    ? {
        items: backup.sharedManuscripts.items.map((manuscript) => ({
          ...structuredClone(manuscript),
          worldId: idMap.get(manuscript.worldId) ?? activeWorldId,
          ...(manuscript.worldIds
            ? {
                worldIds: [
                  ...new Set(
                    manuscript.worldIds.map((oldId) => idMap.get(oldId) ?? oldId),
                  ),
                ],
              }
            : {}),
        })),
        nodes: backup.sharedManuscripts.nodes.map((node) => ({
          ...structuredClone(node),
          ...(typeof node.worldId === "string" && node.worldId
            ? { worldId: idMap.get(node.worldId) ?? activeWorldId }
            : {}),
        })),
        ...(backup.sharedManuscripts.activeManuscriptId
          ? { activeManuscriptId: backup.sharedManuscripts.activeManuscriptId }
          : {}),
        activeManuscriptByWorld: Object.fromEntries(
          Object.entries(backup.sharedManuscripts.activeManuscriptByWorld)
            .flatMap(([oldWorldId, manuscriptId]) => {
              const mappedWorldId = idMap.get(oldWorldId);
              return mappedWorldId ? [[mappedWorldId, manuscriptId]] : [];
            }),
        ),
        activeNodeByManuscript: { ...backup.sharedManuscripts.activeNodeByManuscript },
      }
    : synthesizeLegacySharedManuscripts(worlds, idMap);

  return {
    worlds,
    activeWorldId,
    sharedManuscripts,
  };
}

/** 按合并或替换模式恢复多世界备份，并在失败时执行事务回滚。 */
export async function restoreMultiWorldBackup(
  backup: MultiWorldBackup,
  mode: MultiWorldImportMode = "replace",
) {
  await saveActiveWorld();
  const registry = useWorldRegistryStore.getState();
  const previousWorlds = [...registry.worlds];
  const previousActiveWorldId = registry.activeWorldId;
  const previousActiveWorkspace = previousActiveWorldId
    ? await loadWorldWorkspace(previousActiveWorldId)
    : undefined;
  const manuscriptSnapshot = useManuscriptStore.getState();
  const previousManuscripts: SharedManuscriptsBackup = {
    items: structuredClone(manuscriptSnapshot.manuscripts),
    nodes: structuredClone(manuscriptSnapshot.nodes),
    activeManuscriptId: manuscriptSnapshot.activeManuscriptId,
    activeManuscriptByWorld: { ...manuscriptSnapshot.activeManuscriptByWorld },
    activeNodeByManuscript: { ...manuscriptSnapshot.activeNodeByManuscript },
  };
  const prepared = prepareMultiWorldImport(backup);
  const createdIds: string[] = [];

  try {
    for (const item of prepared.worlds) {
      await saveWorldWorkspace(item.record.id, item.workspace);
      createdIds.push(item.record.id);
    }

    if (mode === "merge" && previousWorlds.length) {
      const mergedManuscripts = mergeManuscriptsIntoExisting(previousManuscripts, prepared.sharedManuscripts);
      useManuscriptStore.setState({
        manuscripts: mergedManuscripts.items,
        nodes: mergedManuscripts.nodes,
        activeManuscriptId: previousManuscripts.activeManuscriptId || mergedManuscripts.items[0]?.id || "",
        activeManuscriptByWorld: mergedManuscripts.activeManuscriptByWorld,
        activeNodeByManuscript: mergedManuscripts.activeNodeByManuscript,
      });
      await flushWorkspacePersistence();
      const worlds = [...previousWorlds, ...prepared.worlds.map((item) => item.record)];
      await stageWorldRegistry(worlds, previousActiveWorldId);
      registry.replace(worlds, previousActiveWorldId);
      return { imported: prepared.worlds.length, activeWorldId: previousActiveWorldId };
    }

    const active = prepared.worlds.find(
      (item) => item.record.id === prepared.activeWorldId,
    ) ?? prepared.worlds[0];
    const worlds = prepared.worlds.map((item) => item.record);
    await restoreWorkspaceBackup(active.workspace, {
      targetWorldId: active.record.id,
      protectOtherWorlds: mode !== "replace",
      commit: async () => {
        useManuscriptStore.setState({
          manuscripts: prepared.sharedManuscripts.items,
          nodes: prepared.sharedManuscripts.nodes,
          activeManuscriptId: prepared.sharedManuscripts.activeManuscriptId ?? prepared.sharedManuscripts.items[0]?.id ?? "",
          activeManuscriptByWorld: prepared.sharedManuscripts.activeManuscriptByWorld,
          activeNodeByManuscript: prepared.sharedManuscripts.activeNodeByManuscript,
        });
        await flushWorkspacePersistence();
        await stageWorldRegistry(worlds, active.record.id);
      },
      rollback: flushWorkspacePersistence,
    });
    registry.replace(worlds, active.record.id);

    if (mode === "replace") {
      await Promise.allSettled(previousWorlds.map((world) => deleteWorldWorkspace(world.id)));
    }
    return { imported: prepared.worlds.length, activeWorldId: active.record.id };
  } catch (error) {
    await Promise.allSettled(createdIds.map((id) => deleteWorldWorkspace(id)));
    if (previousActiveWorkspace) restoreWorkspaceSnapshot(previousActiveWorkspace);
    useManuscriptStore.setState({
      manuscripts: previousManuscripts.items,
      nodes: previousManuscripts.nodes,
      activeManuscriptId: previousManuscripts.activeManuscriptId ?? "",
      activeManuscriptByWorld: previousManuscripts.activeManuscriptByWorld,
      activeNodeByManuscript: previousManuscripts.activeNodeByManuscript,
    });
    await flushWorkspacePersistence();
    await stageWorldRegistry(previousWorlds, previousActiveWorldId);
    registry.replace(previousWorlds, previousActiveWorldId);
    throw error;
  }
}
