import {
  readRecord,
  STORE_ENTRY_DRAFTS,
  writeRecord,
} from "../../shared/storage/database";

export type EntryDraftRecord = {
  entryId: string;
  content: string;
  updatedAt: string;
};

const draftWriteQueues = new Map<string, Promise<void>>();

/** 从持久化存储读取指定词条的草稿记录。 */
export function readEntryDraft(entryId: string) {
  return readRecord<EntryDraftRecord>(STORE_ENTRY_DRAFTS, entryId);
}

/** 按词条 ID 串行排队写入草稿内容到本地存储，避免并发覆盖。 */
export function writeEntryDraft(entryId: string, content: string) {
  const draft: EntryDraftRecord = {
    entryId,
    content,
    updatedAt: new Date().toISOString(),
  };
  const previous = draftWriteQueues.get(entryId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() =>
    writeRecord(STORE_ENTRY_DRAFTS, entryId, draft),
  );
  draftWriteQueues.set(entryId, next);
  void next.finally(() => {
    if (draftWriteQueues.get(entryId) === next) draftWriteQueues.delete(entryId);
  }).catch(() => undefined);
  return next;
}
