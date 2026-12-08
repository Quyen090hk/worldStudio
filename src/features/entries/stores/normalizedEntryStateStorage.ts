import { STORE_ENTRIES, STORE_ENTRY_REVISIONS } from "../../../shared/storage/database";
import { createNormalizedPersistStorage } from "../../../shared/storage/normalizedPersistStorage";
import type { Entry, EntryRevision } from "../types";

type PersistedEntryState = { entries: Entry[]; revisions: EntryRevision[] };

const normalized = createNormalizedPersistStorage<PersistedEntryState>({
  collections: [
    { field: "entries", idsField: "_entryIds", store: STORE_ENTRIES },
    { field: "revisions", idsField: "_revisionIds", store: STORE_ENTRY_REVISIONS },
  ],
});

/** 词条 store 使用的对象级持久化存储：按记录增量、合并写入并以单事务提交。 */
export const entryPersistStorage = normalized.storage;

/** 字符串信封接口，供直接读写 JSON 状态的调用方与测试使用。 */
export const normalizedEntryStateStorage = normalized.stringStorage;

/** 立即提交挂起的词条写入并等待其完成。 */
export function waitForEntryStateWrites() {
  return normalized.waitForWrites();
}
