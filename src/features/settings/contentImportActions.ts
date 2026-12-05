import { useEntryStore } from "../entries/stores/useEntryStore";
import { waitForEntryStateWrites } from "../entries/stores/normalizedEntryStateStorage";
import type { EntryInput } from "../entries/types";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { isWorldWorkspaceTransitioning, withWorldWorkspaceOperation } from "../world/workspaceActivity";

/** 在确认当前仍处于预览所属世界后将导入词条串行提交到工作区。 */
export async function importContentEntries(inputs: EntryInput[], worldId: string) {
  if (isWorldWorkspaceTransitioning() || worldId !== useWorldRegistryStore.getState().activeWorldId) {
    throw new DOMException("Content import cancelled", "AbortError");
  }
  return withWorldWorkspaceOperation(() => commitContentEntries(inputs, worldId));
}

/** 写入导入词条并等待持久化完成，失败时仅回滚本次新增记录。 */
async function commitContentEntries(inputs: EntryInput[], worldId: string) {
  if (worldId !== useWorldRegistryStore.getState().activeWorldId) {
    throw new DOMException("Content import cancelled", "AbortError");
  }
  const previousIds = new Set(useEntryStore.getState().entries.map((entry) => entry.id));
  const count = useEntryStore.getState().importEntries(inputs);
  const imported = new Set(useEntryStore.getState().entries.filter((entry) => !previousIds.has(entry.id)));
  try {
    await waitForEntryStateWrites();
    return count;
  } catch (error) {
    if (worldId === useWorldRegistryStore.getState().activeWorldId) {
      // Never roll back concurrent edits or records belonging to another world.
      const removedIds = new Set(useEntryStore.getState().entries.filter((entry) => imported.has(entry)).map((entry) => entry.id));
      useEntryStore.setState((state) => ({
        entries: state.entries.filter((entry) => !removedIds.has(entry.id)),
        revisions: state.revisions.filter((revision) => !removedIds.has(revision.entryId)),
      }));
      await waitForEntryStateWrites().catch(() => undefined);
    }
    throw error;
  }
}
