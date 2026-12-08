export type StorageEstimateInfo = {
  usage: number;
  quota: number;
  persisted: boolean;
};

export type StorageWriteErrorEvent = {
  quotaExceeded: boolean;
  message: string;
};

let currentWriteError: StorageWriteErrorEvent | null = null;
const errorListeners = new Set<() => void>();

/** 通知所有订阅者本地持久化错误状态发生变化。 */
function emitWriteErrorChange() {
  for (const listener of errorListeners) listener();
}

/** 判断异常是否由浏览器本地存储配额耗尽引起。 */
export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return (
    candidate.name === "QuotaExceededError" ||
    candidate.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    candidate.code === 22 ||
    candidate.code === 1014
  );
}

/** 上报一次存储写入失败，供全局工作区提示条向用户展示并引导备份。 */
export function reportStorageWriteError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "Storage write failed");
  const quotaExceeded = isQuotaExceededError(error);
  if (
    currentWriteError &&
    currentWriteError.quotaExceeded === quotaExceeded &&
    currentWriteError.message === message
  ) {
    return;
  }
  currentWriteError = { quotaExceeded, message };
  emitWriteErrorChange();
}

/** 在后续写入成功后清除持久化的错误告警。 */
export function clearStorageWriteError() {
  if (!currentWriteError) return;
  currentWriteError = null;
  emitWriteErrorChange();
}

/** 读取当前最新的存储写入错误快照。 */
export function getStorageWriteError() {
  return currentWriteError;
}

/** 订阅存储写入错误状态变化，兼容 React useSyncExternalStore。 */
export function subscribeStorageWriteError(listener: () => void) {
  errorListeners.add(listener);
  return () => {
    errorListeners.delete(listener);
  };
}

/** 向浏览器申请持久化存储权限，避免空间紧张时静默驱逐 IndexedDB 数据。 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  try {
    if (navigator.storage.persisted && await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** 读取浏览器存储用量、总配额与持久化状态；不支持的环境返回 null。 */
export async function getStorageEstimate(): Promise<StorageEstimateInfo | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted ? navigator.storage.persisted().catch(() => false) : Promise.resolve(false),
    ]);
    return {
      usage: typeof estimate.usage === "number" ? estimate.usage : 0,
      quota: typeof estimate.quota === "number" ? estimate.quota : 0,
      persisted: Boolean(persisted),
    };
  } catch {
    return null;
  }
}
