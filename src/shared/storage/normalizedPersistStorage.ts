import type { PersistStorage, StateStorage, StorageValue } from "zustand/middleware";

import {
  readRecord,
  readRecords,
  registerPersistenceFlusher,
  STORE_STATE,
  writeBatch,
  type BatchOperation,
  type StoreName,
} from "./database";
import { clearStorageWriteError, reportStorageWriteError } from "./storagePersistence";

type Identified = { id: string };

export type NormalizedCollection = {
  /** 状态中保存记录的字段名，例如 `entries`。 */
  field: string;
  /**
   * 记录的形状：`array` 为带 `id` 的对象数组（默认），
   * `record` 为以键名为 ID 的对象字典（例如按地图 ID 索引的几何数据）。
   */
  kind?: "array" | "record";
  /** 状态信封中保存有序 ID 索引的字段名，例如 `_entryIds`。 */
  idsField: string;
  /** 记录独立存放的 IndexedDB 对象仓库。 */
  store: StoreName;
};

type NormalizedState = Record<string, unknown> & { _normalized?: boolean };
type Envelope = StorageValue<NormalizedState>;

export type NormalizedPersistOptions = {
  collections: NormalizedCollection[];
  /** 读取后对还原出的状态做迁移；应尽量返回原对象以保留引用比较的效果。 */
  afterRead?: (state: NormalizedState) => Promise<void> | void;
  /** 为本次变更追加需要在同一事务中执行的操作（例如清理旧版遗留键）。 */
  extraOperations?: (field: string, changed: unknown[], removedIds: string[]) => BatchOperation[];
  /** 合并连续写入的等待时间（毫秒）。 */
  delayMs?: number;
};

/**
 * 创建一个按记录拆分的 zustand 持久化存储：
 * - 直接接收状态对象，不再在每次更新时把整个 store 序列化成 JSON；
 * - 依靠不可变更新的对象引用判断哪些记录变了，避免对全部记录计算 JSON 指纹；
 * - 连续更新按 latest-wins 合并，同一时刻只有一个写入在执行；
 * - 记录、删除与 ID 索引在同一个 IndexedDB 事务中原子提交。
 * 磁盘格式与旧版字符串信封保持兼容。
 */
/** 把状态字段展开成有序的 [ID, 记录] 对。 */
function collectionPairs(collection: NormalizedCollection, raw: unknown): Array<[string, unknown]> {
  if (collection.kind === "record") {
    return raw && typeof raw === "object" && !Array.isArray(raw) ? Object.entries(raw) : [];
  }
  return Array.isArray(raw) ? (raw as Identified[]).map((item) => [item.id, item]) : [];
}

/** 由有序的 [ID, 记录] 对重建状态字段。 */
function collectionValue(collection: NormalizedCollection, pairs: Array<[string, unknown]>) {
  return collection.kind === "record" ? Object.fromEntries(pairs) : pairs.map(([, item]) => item);
}

export function createNormalizedPersistStorage<S>(options: NormalizedPersistOptions) {
  const delayMs = options.delayMs ?? 0;
  let refs = new Map<string, Map<string, unknown>>();
  let pending: { name: string; value: Envelope } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let lastError: unknown = null;

  /** 把一次状态快照拆分成记录操作并以单事务提交。 */
  async function writeSnapshot(name: string, value: Envelope) {
    const state: NormalizedState = { ...(value.state ?? {}) };
    const operations: BatchOperation[] = [];
    const nextRefs = new Map<string, Map<string, unknown>>();
    for (const collection of options.collections) {
      const pairs = collectionPairs(collection, state[collection.field]);
      const previous = refs.get(collection.field) ?? new Map<string, unknown>();
      const next = new Map<string, unknown>();
      const changed: unknown[] = [];
      for (const [id, item] of pairs) {
        next.set(id, item);
        if (previous.get(id) !== item) {
          changed.push(item);
          operations.push({ type: "put", store: collection.store, key: id, value: item });
        }
      }
      const removedIds = [...previous.keys()].filter((id) => !next.has(id));
      for (const id of removedIds) operations.push({ type: "delete", store: collection.store, key: id });
      if (options.extraOperations) operations.push(...options.extraOperations(collection.field, changed, removedIds));
      state[collection.idsField] = pairs.map(([id]) => id);
      state[collection.field] = collectionValue(collection, []);
      nextRefs.set(collection.field, next);
    }
    state._normalized = true;
    operations.push({ type: "put", store: STORE_STATE, key: name, value: JSON.stringify({ ...value, state }) });
    await writeBatch(operations);
    // Only advance the baseline after the commit, so a failed write is retried next time.
    refs = nextRefs;
  }

  /** 依次写入最新的待写快照，直到队列清空。 */
  function drain(): Promise<void> {
    if (running) return running;
    running = (async () => {
      try {
        while (pending) {
          const job = pending;
          pending = null;
          try {
            await writeSnapshot(job.name, job.value);
            lastError = null;
            clearStorageWriteError();
          } catch (error) {
            lastError = error;
            reportStorageWriteError(error);
          }
        }
      } finally {
        running = null;
        if (pending) schedule();
      }
    })();
    return running;
  }

  /** 在合并窗口结束后开始写入。 */
  function schedule() {
    if (timer || running) return;
    timer = setTimeout(() => {
      timer = null;
      void drain();
    }, delayMs);
  }

  /** 立即写入所有待写状态，并等待写入完成；最近一次写入失败时抛出错误。 */
  async function waitForWrites() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    while (pending || running) await drain();
    if (lastError) throw lastError;
  }

  /** 读取信封并从独立对象仓库重组记录数组。 */
  async function read(name: string): Promise<Envelope | null> {
    await waitForWrites().catch(() => undefined);
    const raw = await readRecord<string>(STORE_STATE, name);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as Envelope;
    const state = (envelope.state ?? {}) as NormalizedState;
    envelope.state = state;
    if (!state._normalized) {
      // Legacy single-record state: the first write moves every record into its own store.
      refs = new Map();
      await options.afterRead?.(state);
      return envelope;
    }
    const nextRefs = new Map<string, Map<string, unknown>>();
    await Promise.all(options.collections.map(async (collection) => {
      const ids = Array.isArray(state[collection.idsField]) ? (state[collection.idsField] as string[]) : [];
      const values = await readRecords<unknown>(collection.store, ids);
      const pairs = ids
        .map((id, index): [string, unknown] => [id, values[index]])
        .filter(([, item]) => item !== undefined);
      state[collection.field] = collectionValue(collection, pairs);
      nextRefs.set(collection.field, new Map(pairs));
    }));
    refs = nextRefs;
    await options.afterRead?.(state);
    return envelope;
  }

  /** 删除状态信封并清空引用基线。 */
  async function remove(name: string) {
    await waitForWrites().catch(() => undefined);
    refs = new Map();
    await writeBatch([{ type: "delete", store: STORE_STATE, key: name }]);
  }

  // 页面隐藏或卸载时立即提交待写内容，避免合并窗口内的修改丢失。
  registerPersistenceFlusher(waitForWrites);
  let unloading = false;
  const canListen = typeof document !== "undefined" && typeof window !== "undefined";
  if (canListen) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void waitForWrites().catch(() => undefined);
    });
    window.addEventListener("pagehide", () => {
      unloading = true;
      void waitForWrites().catch(() => undefined);
    });
    window.addEventListener("beforeunload", () => {
      unloading = true;
      void waitForWrites().catch(() => undefined);
    });
    window.addEventListener("pageshow", () => { unloading = false; });
  }

  /** 页面已隐藏或正在卸载时不再等待合并窗口。 */
  function shouldWriteImmediately() {
    return unloading || (canListen && document.visibilityState === "hidden");
  }

  const storage: PersistStorage<S> = {
    getItem: (name) => read(name) as Promise<StorageValue<S> | null>,
    setItem: (name, value) => {
      pending = { name, value: value as unknown as Envelope };
      if (shouldWriteImmediately()) void waitForWrites().catch(() => undefined);
      else schedule();
    },
    removeItem: (name) => remove(name),
  };

  /** 字符串接口，兼容直接读写 JSON 信封的旧调用方与测试。 */
  const stringStorage: StateStorage = {
    async getItem(name) {
      const envelope = await read(name);
      return envelope ? JSON.stringify(envelope) : null;
    },
    async setItem(name, value) {
      pending = { name, value: JSON.parse(value) as Envelope };
      await waitForWrites();
    },
    removeItem: (name) => remove(name),
  };

  return { storage, stringStorage, waitForWrites };
}
