/** 安全读取 localStorage，在沙盒 SecurityError 或不可用环境下返回 null 而不抛出异常。 */
export function safeGetLocalStorage(key: string): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 安全写入 localStorage，在受限或配额已满环境中静默忽略异常。 */
export function safeSetLocalStorage(key: string, value: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage access errors in restricted or full-quota environments.
  }
}

/** 安全移除 localStorage 中的指定键值，忽略受限浏览器环境下的存储异常。 */
export function safeRemoveLocalStorage(key: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}
