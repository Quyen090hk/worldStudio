import type { Manuscript, ManuscriptNode } from "./types";

/** 归一化并返回指定书稿关联的全部去重世界 ID 列表（兼容旧版仅含单个 worldId 的记录）。 */
export function getManuscriptWorldIds(manuscript: Pick<Manuscript, "worldId" | "worldIds">): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  /** 清洗并去重写入单个世界 ID。 */
  const append = (id: string | undefined | null) => {
    if (typeof id !== "string") return;
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };
  if (Array.isArray(manuscript.worldIds)) {
    for (const id of manuscript.worldIds) append(id);
  }
  append(manuscript.worldId);
  return result;
}

/** 解析大纲节点最终生效的绑定世界 ID；若自身未绑定则逐级向父章/父卷继承。 */
export function resolveNodeWorldId(
  node: ManuscriptNode | null | undefined,
  nodes: readonly ManuscriptNode[],
): string | null {
  if (!node) return null;
  const byId = new Map(nodes.map((item) => [item.id, item]));
  const visited = new Set<string>();
  let current: ManuscriptNode | undefined = node;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (typeof current.worldId === "string" && current.worldId.trim()) {
      return current.worldId;
    }
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return null;
}

/** 按全局活动书稿、当前世界关联及首部兜底顺序解析当前展示的书稿对象。 */
export function getActiveManuscript(
  manuscripts: readonly Manuscript[],
  activeManuscriptId: string,
  activeManuscriptByWorld: Record<string, string>,
  activeWorldId: string,
): Manuscript | null {
  if (!manuscripts.length) return null;
  if (activeManuscriptId) {
    const matched = manuscripts.find((item) => item.id === activeManuscriptId);
    if (matched) return matched;
  }
  if (activeWorldId) {
    const byWorldId = activeManuscriptByWorld[activeWorldId];
    if (byWorldId) {
      const matched = manuscripts.find((item) => item.id === byWorldId);
      if (matched) return matched;
    }
    const containingWorld = manuscripts.find((item) => getManuscriptWorldIds(item).includes(activeWorldId));
    if (containingWorld) return containingWorld;
  }
  return manuscripts[0] ?? null;
}
