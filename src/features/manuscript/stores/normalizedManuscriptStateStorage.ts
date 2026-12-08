import {
  readRecords,
  STORE_MANUSCRIPT_NODES,
  STORE_MANUSCRIPTS,
  STORE_STATE,
  type BatchOperation,
} from "../../../shared/storage/database";
import { createNormalizedPersistStorage } from "../../../shared/storage/normalizedPersistStorage";
import type { Manuscript, ManuscriptNode } from "../types";
import { countManuscriptWords } from "../manuscriptWordCount";
import { isCreativeRun, separateCreativeRuns } from "../creativeRun";

/** 旧版独立存放创作运行记录的状态键。 */
function legacyCreativeRunKey(nodeId: string) {
  return `world-studio.creative-run.${nodeId}`;
}

/**
 * 迁移旧版节点字数与独立存储的创作运行记录，并分离全章与划词提案。
 * 无需迁移的节点原样返回，以保留引用让增量写入跳过它们。
 */
async function migrateCreativeRuns(nodes: ManuscriptNode[]) {
  const legacyRuns = await readRecords<unknown>(STORE_STATE, nodes.map((node) => legacyCreativeRunKey(node.id)));
  return nodes.map((stored, index) => {
    const saved = legacyRuns[index];
    const needsWordCount = stored.wordCount === undefined;
    if (!needsWordCount && !stored.creativeRun && !stored.selectionRun && saved === undefined) return stored;
    const node = needsWordCount ? { ...stored, wordCount: countManuscriptWords(stored.content) } : stored;
    if (node.creativeRun || node.selectionRun) return separateCreativeRuns(node);
    return isCreativeRun(saved) && saved.nodeId === node.id && saved.manuscriptId === node.manuscriptId
      ? separateCreativeRuns({ ...node, creativeRun: saved })
      : node;
  });
}

type PersistedManuscriptState = { manuscripts: Manuscript[]; nodes: ManuscriptNode[]; [key: string]: unknown };

const normalized = createNormalizedPersistStorage<PersistedManuscriptState>({
  collections: [
    { field: "manuscripts", idsField: "_manuscriptIds", store: STORE_MANUSCRIPTS },
    { field: "nodes", idsField: "_nodeIds", store: STORE_MANUSCRIPT_NODES },
  ],
  async afterRead(state) {
    if (Array.isArray(state.nodes)) state.nodes = await migrateCreativeRuns(state.nodes as ManuscriptNode[]);
  },
  extraOperations(field, changed, removedIds) {
    if (field !== "nodes") return [];
    // The replacement is committed in the same transaction, so the legacy record can go.
    const migratedOrRemoved = [
      ...(changed as ManuscriptNode[]).filter((node) => node.creativeRun || node.selectionRun).map((node) => node.id),
      ...removedIds,
    ];
    return migratedOrRemoved.map((id): BatchOperation => ({ type: "delete", store: STORE_STATE, key: legacyCreativeRunKey(id) }));
  },
});

/** 书稿 store 使用的对象级持久化存储：按记录增量、合并写入并以单事务提交。 */
export const manuscriptPersistStorage = normalized.storage;

/** 字符串信封接口，供直接读写 JSON 状态的调用方与测试使用。 */
export const normalizedManuscriptStateStorage = normalized.stringStorage;

/** 立即提交挂起的书稿写入并等待其完成。 */
export function waitForManuscriptStateWrites() {
  return normalized.waitForWrites();
}
