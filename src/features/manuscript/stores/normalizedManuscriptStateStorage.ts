import type { StateStorage } from "zustand/middleware";

import {
  deleteRecord,
  indexedDbStateStorage,
  readAllRecords,
  readRecord,
  STORE_STATE,
  STORE_MANUSCRIPTS,
  STORE_MANUSCRIPT_NODES,
  writeRecord,
} from "../../../shared/storage/database";
import type { Manuscript, ManuscriptNode } from "../types";
import { countManuscriptWords } from "../manuscriptWordCount";
import { isCreativeRun, separateCreativeRuns, type CreativeRun } from "../creativeRun";

/** 迁移旧版节点字数与独立存储的创作运行记录，并分离全章与划词提案。 */
async function migrateCreativeRuns(nodes: ManuscriptNode[]) {
  return Promise.all(nodes.map(async (stored) => {
    const node = { ...stored, wordCount: stored.wordCount ?? countManuscriptWords(stored.content) };
    if (node.creativeRun || node.selectionRun) return separateCreativeRuns(node);
    const saved = await readRecord<unknown>(STORE_STATE, `world-studio.creative-run.${node.id}`);
    return isCreativeRun(saved) && saved.nodeId === node.id && saved.manuscriptId === node.manuscriptId
      ? separateCreativeRuns({ ...node, creativeRun: saved })
      : node;
  }));
}

type PersistedEnvelope = {
  state?: {
    manuscripts?: Manuscript[];
    nodes?: ManuscriptNode[];
    _manuscriptIds?: string[];
    _nodeIds?: string[];
    _normalized?: boolean;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

let queue = Promise.resolve();
let manuscriptFingerprints = new Map<string, string>();
let nodeFingerprints = new Map<string, string>();

/** 返回当前串行化写入队列的 Promise，供外部等待持久化完成。 */
export function waitForManuscriptStateWrites() {
  return queue;
}

/** 将变更的记录增量写入 IndexedDB 对应存储表，并删除已移除记录及旧版兼容键。 */
async function writeChanges<T extends { id: string; creativeRun?: CreativeRun; selectionRun?: CreativeRun }>(
  store: typeof STORE_MANUSCRIPTS | typeof STORE_MANUSCRIPT_NODES,
  values: T[],
  previous: Map<string, string>,
) {
  const next = new Map(values.map((value) => [value.id, JSON.stringify(value)]));
  const changed = values.filter((value) => previous.get(value.id) !== next.get(value.id));
  await Promise.all(changed.map((value) => writeRecord(store, value.id, value)));
  const removed = [...previous.keys()].filter((id) => !next.has(id));
  await Promise.all(removed.map((id) => deleteRecord(store, id)));
  if (store === STORE_MANUSCRIPT_NODES) {
    // Remove the legacy record only after its replacement has been written.
    const migratedOrRemoved = [...changed.filter((value) => value.creativeRun || value.selectionRun).map((value) => value.id), ...removed];
    await Promise.all(migratedOrRemoved.map((id) => deleteRecord(STORE_STATE, `world-studio.creative-run.${id}`)));
  }
  return next;
}

export const normalizedManuscriptStateStorage: StateStorage = {
  /** 从 IndexedDB 读取并重组归一化存储的手稿与节点状态。 */
  async getItem(name) {
    const raw = await indexedDbStateStorage.getItem(name);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as PersistedEnvelope;
    if (!envelope.state?._normalized) {
      if (Array.isArray(envelope.state?.nodes)) {
        envelope.state.nodes = await migrateCreativeRuns(envelope.state.nodes);
      }
      return JSON.stringify(envelope);
    }

    const [allManuscripts, allNodes] = await Promise.all([
      readAllRecords<Manuscript>(STORE_MANUSCRIPTS),
      readAllRecords<ManuscriptNode>(STORE_MANUSCRIPT_NODES),
    ]);
    const manuscriptsById = new Map(allManuscripts.map((item) => [item.id, item]));
    const nodesById = new Map(allNodes.map((item) => [item.id, item]));
    const manuscripts = (envelope.state._manuscriptIds ?? [])
      .map((id) => manuscriptsById.get(id))
      .filter((item): item is Manuscript => Boolean(item));
    const storedNodes = (envelope.state._nodeIds ?? [])
      .map((id) => nodesById.get(id))
      .filter((item): item is ManuscriptNode => Boolean(item));
    manuscriptFingerprints = new Map(manuscripts.map((item) => [item.id, JSON.stringify(item)]));
    nodeFingerprints = new Map(storedNodes.map((item) => [item.id, JSON.stringify(item)]));
    envelope.state.manuscripts = manuscripts;
    envelope.state.nodes = await migrateCreativeRuns(storedNodes);
    return JSON.stringify(envelope);
  },

  /** 将手稿与节点数据按增量写入独立存储表后，仅在状态信封中保留索引 ID。 */
  setItem(name, value) {
    const operation = queue.catch(() => undefined).then(async () => {
      const envelope = JSON.parse(value) as PersistedEnvelope;
      const state = envelope.state ?? {};
      const manuscripts = Array.isArray(state.manuscripts) ? state.manuscripts : [];
      const nodes = Array.isArray(state.nodes) ? state.nodes : [];
      manuscriptFingerprints = await writeChanges(STORE_MANUSCRIPTS, manuscripts, manuscriptFingerprints);
      nodeFingerprints = await writeChanges(STORE_MANUSCRIPT_NODES, nodes, nodeFingerprints);
      state._manuscriptIds = manuscripts.map((item) => item.id);
      state._nodeIds = nodes.map((item) => item.id);
      state._normalized = true;
      state.manuscripts = [];
      state.nodes = [];
      envelope.state = state;
      await indexedDbStateStorage.setItem(name, JSON.stringify(envelope));
    });
    queue = operation;
    return operation;
  },

  /** 清空内存指纹缓存并移除指定存储键。 */
  async removeItem(name) {
    await queue.catch(() => undefined);
    manuscriptFingerprints = new Map();
    nodeFingerprints = new Map();
    await indexedDbStateStorage.removeItem(name);
  },
};
