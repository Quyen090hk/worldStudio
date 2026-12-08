import type { StateStorage } from "zustand/middleware";
import { clearStorageWriteError, reportStorageWriteError } from "./storagePersistence";

export const DATABASE_NAME = "world-studio";
export const DATABASE_VERSION = 6;

export const STORE_STATE = "state";
export const STORE_WORKSPACES = "workspaces";
export const STORE_MAP_IMAGES = "map-images";
export const STORE_ASSET_FILES = "asset-files";
export const STORE_ASSET_THUMBNAILS = "asset-thumbnails";
export const STORE_ENTRY_DRAFTS = "entry-drafts";
export const STORE_ENTRIES = "entries";
export const STORE_ENTRY_REVISIONS = "entry-revisions";
export const STORE_MANUSCRIPTS = "manuscripts";
export const STORE_MANUSCRIPT_NODES = "manuscript-nodes";
/** 地图历史快照（含预览图）按快照 ID 独立存放。 */
export const STORE_MAP_SNAPSHOTS = "map-snapshots";
/** 程序化生成地图的几何数据按地图 ID 独立存放。 */
export const STORE_MAP_GEOMETRY = "map-geometry";

export type StoreName =
  | typeof STORE_STATE
  | typeof STORE_WORKSPACES
  | typeof STORE_MAP_IMAGES
  | typeof STORE_ASSET_FILES
  | typeof STORE_ASSET_THUMBNAILS
  | typeof STORE_ENTRY_DRAFTS
  | typeof STORE_ENTRIES
  | typeof STORE_ENTRY_REVISIONS
  | typeof STORE_MANUSCRIPTS
  | typeof STORE_MANUSCRIPT_NODES
  | typeof STORE_MAP_SNAPSHOTS
  | typeof STORE_MAP_GEOMETRY;

let databasePromise: Promise<IDBDatabase> | null = null;
const memoryFallback = new Map<string, unknown>();
/** 正在写入 IndexedDB 的状态键及其写入任务。 */
const inflightStateWrites = new Map<string, Promise<void>>();
/** 等待写入的最新状态值；同一键在写入期间的多次更新只保留最后一次。 */
const pendingStateWrites = new Map<string, {
  value: string;
  waiters: Array<{ resolve: () => void; reject: (error: unknown) => void }>;
}>();

/** 其他持久化通道（例如按记录拆分的 store）注册的刷新函数。 */
const persistenceFlushers = new Set<() => Promise<void>>();

/** 注册一个持久化刷新函数，使 `waitForIndexedDbStateWrites` 一并等待它完成。 */
export function registerPersistenceFlusher(flush: () => Promise<void>) {
  persistenceFlushers.add(flush);
  return () => persistenceFlushers.delete(flush);
}

/** 等待所有排队的 IndexedDB 状态存储写入任务完成（含已注册的拆分存储）。 */
export async function waitForIndexedDbStateWrites() {
  const flushes = Promise.all([...persistenceFlushers].map((flush) => flush()));
  while (inflightStateWrites.size || pendingStateWrites.size) {
    for (const name of pendingStateWrites.keys()) pumpStateWrite(name);
    await Promise.all([...inflightStateWrites.values()]);
    // Let the settled writes remove themselves before checking again.
    await Promise.resolve();
  }
  await flushes;
}

/** 若指定键当前没有进行中的写入，则把最新的待写值提交到 IndexedDB。 */
function pumpStateWrite(name: string) {
  if (inflightStateWrites.has(name)) return;
  const slot = pendingStateWrites.get(name);
  if (!slot) return;
  pendingStateWrites.delete(name);
  const write = writeRecord(STORE_STATE, name, slot.value);
  inflightStateWrites.set(name, write);
  write
    .then(
      () => {
        clearStorageWriteError();
        slot.waiters.forEach((waiter) => waiter.resolve());
      },
      (error: unknown) => {
        reportStorageWriteError(error);
        slot.waiters.forEach((waiter) => waiter.reject(error));
      },
    )
    .finally(() => {
      if (inflightStateWrites.get(name) === write) inflightStateWrites.delete(name);
      pumpStateWrite(name);
    });
}

/** 生成无 IndexedDB 环境下的内存回退存储键名。 */
function memoryKey(storeName: StoreName, key: IDBValidKey) {
  return `${storeName}:${String(key)}`;
}

/** 打开并按需升级 IndexedDB 数据库实例，复用连接并在版本变更时自动重置缓存。 */
export function openDatabase() {
  if (databasePromise) return databasePromise;
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable"));
  }

  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      for (const storeName of [
        STORE_STATE,
        STORE_WORKSPACES,
        STORE_MAP_IMAGES,
        STORE_ASSET_FILES,
        STORE_ASSET_THUMBNAILS,
        STORE_ENTRY_DRAFTS,
        STORE_ENTRIES,
        STORE_ENTRY_REVISIONS,
        STORE_MANUSCRIPTS,
        STORE_MANUSCRIPT_NODES,
        STORE_MAP_SNAPSHOTS,
        STORE_MAP_GEOMETRY,
      ]) {
        if (!request.result.objectStoreNames.contains(storeName)) {
          request.result.createObjectStore(storeName);
        }
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error ?? new Error("Unable to open IndexedDB"));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error("IndexedDB upgrade was blocked"));
    };
  });

  return databasePromise;
}

/** 从指定对象仓库按主键读取单条记录，在无 IndexedDB 环境下自动读取内存回退表。 */
export async function readRecord<T>(storeName: StoreName, key: IDBValidKey) {
  if (typeof indexedDB === "undefined") {
    return memoryFallback.get(memoryKey(storeName, key)) as T | undefined;
  }
  const database = await openDatabase();
  return new Promise<T | undefined>((resolve, reject) => {
    const request = database
      .transaction(storeName, "readonly")
      .objectStore(storeName)
      .get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

/** 读取指定对象仓库中的全部记录列表，兼容无 IndexedDB 环境的内存回退。 */
export async function readAllRecords<T>(storeName: StoreName) {
  if (typeof indexedDB === "undefined") {
    const prefix = `${storeName}:`;
    return [...memoryFallback.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, value]) => value as T);
  }
  const database = await openDatabase();
  return new Promise<T[]>((resolve, reject) => {
    const request = database.transaction(storeName, "readonly").objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

/** 向指定对象仓库写入或覆盖单条记录，并在事务完成后返回。 */
export async function writeRecord<T>(
  storeName: StoreName,
  key: IDBValidKey,
  value: T,
) {
  if (typeof indexedDB === "undefined") {
    memoryFallback.set(memoryKey(storeName, key), value);
    return;
  }
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** 在单个只读事务中按主键批量读取多条记录，结果顺序与 keys 一致。 */
export async function readRecords<T>(storeName: StoreName, keys: IDBValidKey[]) {
  if (!keys.length) return [] as Array<T | undefined>;
  if (typeof indexedDB === "undefined") {
    return keys.map((key) => memoryFallback.get(memoryKey(storeName, key)) as T | undefined);
  }
  const database = await openDatabase();
  return new Promise<Array<T | undefined>>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const store = transaction.objectStore(storeName);
    const results = new Array<T | undefined>(keys.length);
    keys.forEach((key, index) => {
      const request = store.get(key);
      request.onsuccess = () => { results[index] = request.result as T | undefined; };
    });
    transaction.oncomplete = () => resolve(results);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export type BatchOperation =
  | { type: "put"; store: StoreName; key: IDBValidKey; value: unknown }
  | { type: "delete"; store: StoreName; key: IDBValidKey };

/**
 * 在一个跨对象仓库的 readwrite 事务中原子地执行一组写入与删除。
 * 任一操作失败时整个事务回滚，避免记录与索引状态不一致。
 */
export async function writeBatch(operations: BatchOperation[]) {
  if (!operations.length) return;
  if (typeof indexedDB === "undefined") {
    // Clone like IndexedDB would, so later mutations cannot alias stored values.
    const staged = operations.map((operation) =>
      operation.type === "put" ? { ...operation, value: structuredClone(operation.value) } : operation,
    );
    for (const operation of staged) {
      const key = memoryKey(operation.store, operation.key);
      if (operation.type === "put") memoryFallback.set(key, operation.value);
      else memoryFallback.delete(key);
    }
    return;
  }
  const database = await openDatabase();
  const storeNames = [...new Set(operations.map((operation) => operation.store))];
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeNames, "readwrite");
    try {
      for (const operation of operations) {
        const store = transaction.objectStore(operation.store);
        if (operation.type === "put") store.put(operation.value, operation.key);
        else store.delete(operation.key);
      }
    } catch (error) {
      transaction.abort();
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** 从指定对象仓库删除指定主键对应的记录。 */
export async function deleteRecord(storeName: StoreName, key: IDBValidKey) {
  if (typeof indexedDB === "undefined") {
    memoryFallback.delete(memoryKey(storeName, key));
    return;
  }
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const indexedDbStateStorage: StateStorage = {
  getItem: async (name) => (await readRecord<string>(STORE_STATE, name)) ?? null,
  /**
   * 串行写入状态键：写入进行中时后续更新会合并，只保留最新值（latest-wins），
   * 每个调用方的 Promise 都会在包含其值或更新值的写入完成后结算。
   */
  setItem: (name, value) => new Promise<void>((resolve, reject) => {
    const slot = pendingStateWrites.get(name);
    if (slot) {
      slot.value = value;
      slot.waiters.push({ resolve, reject });
    } else {
      pendingStateWrites.set(name, { value, waiters: [{ resolve, reject }] });
    }
    pumpStateWrite(name);
  }),
  removeItem: async (name) => {
    await inflightStateWrites.get(name)?.catch(() => undefined);
    await deleteRecord(STORE_STATE, name);
  },
};

import { safeRemoveLocalStorage } from "./safeStorage";

const LEGACY_BUSINESS_KEYS = [
  "world-studio.entries.v1",
  "world-studio.relationships.v1",
  "world-studio.timeline.v1",
  "world-studio.map.v2",
  "world-studio.canvas.v1",
  "world-studio.assets.v1",
  "world-studio.graph-settings.v2",
  "world-studio.profile.v1",
  "world-studio.world-registry.v1",
];

/** 清理 localStorage 中遗留的旧版业务数据键（业务数据现由 IndexedDB 托管，localStorage 仅保留界面偏好）。 */
export function clearLegacyBusinessStorage() {
  for (const key of LEGACY_BUSINESS_KEYS) safeRemoveLocalStorage(key);
}
