import type { WorkspaceBackup } from "../settings/workspaceBackup";
import { deleteRecord, readRecord, STORE_WORKSPACES, writeRecord } from "../../shared/storage/database";

/** 将指定 ID 的世界工作区快照保存到 IndexedDB。 */
export function saveWorldWorkspace(id: string, backup: WorkspaceBackup) {
  return writeRecord(STORE_WORKSPACES, id, backup);
}

/** 从 IndexedDB 读取指定 ID 的世界工作区快照。 */
export function loadWorldWorkspace(id: string) {
  return readRecord<WorkspaceBackup>(STORE_WORKSPACES, id);
}

/** 从 IndexedDB 删除指定 ID 的世界工作区快照。 */
export function deleteWorldWorkspace(id: string) {
  return deleteRecord(STORE_WORKSPACES, id);
}
