import type { StateStorage } from "zustand/middleware";

export const DATABASE_NAME = "world-studio";
export const DATABASE_VERSION = 5;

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

type StoreName =
  | typeof STORE_STATE
  | typeof STORE_WORKSPACES
  | typeof STORE_MAP_IMAGES
  | typeof STORE_ASSET_FILES
  | typeof STORE_ASSET_THUMBNAILS
  | typeof STORE_ENTRY_DRAFTS
  | typeof STORE_ENTRIES
  | typeof STORE_ENTRY_REVISIONS
  | typeof STORE_MANUSCRIPTS
  | typeof STORE_MANUSCRIPT_NODES;

let databasePromise: Promise<IDBDatabase> | null = null;
const memoryFallback = new Map<string, unknown>();
const writeQueues = new Map<string, Promise<void>>();

/** 等待所有排队的 IndexedDB 状态存储写入任务完成。 */
export async function waitForIndexedDbStateWrites() {
  await Promise.all([...writeQueues.values()]);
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
  setItem: async (name, value) => {
    const previous = writeQueues.get(name) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() =>
      writeRecord(STORE_STATE, name, value),
    );
    writeQueues.set(name, next);
    try {
      await next;
    } finally {
      if (writeQueues.get(name) === next) writeQueues.delete(name);
    }
  },
  removeItem: async (name) => deleteRecord(STORE_STATE, name),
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
