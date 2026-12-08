import { create } from "zustand";
import { persist, type PersistStorage } from "zustand/middleware";

import { manuscriptPersistStorage } from "./normalizedManuscriptStateStorage";
import type { Manuscript, ManuscriptNode, ManuscriptNodeKind } from "../types";
import { countManuscriptWords } from "../manuscriptWordCount";
import { getManuscriptWorldIds } from "../manuscriptWorlds";

const EMPTY_MANUSCRIPT_DOCUMENT = JSON.stringify({
  format: "tiptap",
  version: 1,
  document: { type: "doc", content: [{ type: "paragraph" }] },
  html: "<p></p>",
});

type ManuscriptStore = {
  manuscripts: Manuscript[];
  nodes: ManuscriptNode[];
  activeManuscriptId: string;
  activeManuscriptByWorld: Record<string, string>;
  activeNodeByManuscript: Record<string, string>;
  createManuscript: (worldId: string, title: string, synopsis?: string, extraWorldIds?: string[]) => string;
  updateManuscript: (manuscriptId: string, patch: Partial<Pick<Manuscript, "title" | "synopsis" | "status" | "targetWordCount">>) => void;
  deleteManuscript: (manuscriptId: string) => void;
  setCurrentManuscript: (manuscriptId: string) => void;
  setActiveManuscript: (worldId: string, manuscriptId: string) => void;
  linkWorldToManuscript: (manuscriptId: string, worldId: string) => void;
  unlinkWorldFromManuscript: (manuscriptId: string, worldId: string) => void;
  removeWorldFromAllManuscripts: (worldId: string) => void;
  createNode: (manuscriptId: string, parentId: string | null, kind: ManuscriptNodeKind, title: string) => string;
  setActiveNode: (manuscriptId: string, nodeId: string) => void;
  updateNode: (nodeId: string, patch: Partial<Pick<ManuscriptNode, "title" | "synopsis" | "content" | "status" | "worldId" | "povEntryId" | "characterEntryIds" | "locationEntryIds" | "timelineItemIds" | "creativeRun" | "selectionRun">>) => void;
  moveNode: (nodeId: string, direction: -1 | 1) => void;
  reorderNode: (nodeId: string, targetId: string) => void;
  restoreNodes: (nodes: ManuscriptNode[]) => void;
  deleteNode: (nodeId: string) => void;
};

/** 生成带指定前缀的唯一标识字符串。 */
function id(prefix: string) {
  return `${prefix}-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}

/** 收集指定父节点及其所有后代节点的 ID 集合。 */
function descendants(nodes: ManuscriptNode[], parentId: string) {
  const ids = new Set([parentId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) { ids.add(node.id); changed = true; }
  }
  return ids;
}

export const useManuscriptStore = create<ManuscriptStore>()(persist((set, get) => ({
  manuscripts: [],
  nodes: [],
  activeManuscriptId: "",
  activeManuscriptByWorld: {},
  activeNodeByManuscript: {},
  /** 创建新书稿并关联初始世界列表，同时设为当前活动书稿。 */
  createManuscript: (worldId, rawTitle, synopsis = "", extraWorldIds = []) => {
    const manuscriptId = id("manuscript");
    const now = new Date().toISOString();
    const worldIds = [...new Set([worldId, ...extraWorldIds].filter((item) => typeof item === "string" && item.trim()))];
    const primaryWorldId = worldIds[0] ?? worldId;
    const manuscript: Manuscript = {
      id: manuscriptId,
      worldId: primaryWorldId,
      worldIds,
      title: rawTitle.trim(),
      synopsis: synopsis.trim(),
      status: "planning",
      targetWordCount: null,
      createdAt: now,
      updatedAt: now,
    };
    set((state) => ({
      manuscripts: [...state.manuscripts, manuscript],
      activeManuscriptId: manuscriptId,
      activeManuscriptByWorld: primaryWorldId
        ? { ...state.activeManuscriptByWorld, [primaryWorldId]: manuscriptId }
        : state.activeManuscriptByWorld,
    }));
    return manuscriptId;
  },
  /** 更新指定书稿的标题、梗概、写作状态或目标字数。 */
  updateManuscript: (manuscriptId, patch) => set((state) => ({
    manuscripts: state.manuscripts.map((manuscript) => manuscript.id === manuscriptId ? { ...manuscript, ...patch, title: patch.title ?? manuscript.title, updatedAt: new Date().toISOString() } : manuscript),
  })),
  /** 删除指定书稿及其全部大纲节点，并切换剩余可用书稿为活动状态。 */
  deleteManuscript: (manuscriptId) => set((state) => {
    const removed = state.manuscripts.find((manuscript) => manuscript.id === manuscriptId);
    if (!removed) return state;
    const manuscripts = state.manuscripts.filter((manuscript) => manuscript.id !== manuscriptId);
    const activeManuscriptByWorld = { ...state.activeManuscriptByWorld };
    for (const [worldId, activeId] of Object.entries(activeManuscriptByWorld)) {
      if (activeId === manuscriptId) activeManuscriptByWorld[worldId] = manuscripts.find((manuscript) => getManuscriptWorldIds(manuscript).includes(worldId))?.id ?? manuscripts[0]?.id ?? "";
    }
    const activeNodeByManuscript = { ...state.activeNodeByManuscript };
    delete activeNodeByManuscript[manuscriptId];
    const activeManuscriptId = state.activeManuscriptId === manuscriptId
      ? (manuscripts[0]?.id ?? "")
      : state.activeManuscriptId;
    return { manuscripts, nodes: state.nodes.filter((node) => node.manuscriptId !== manuscriptId), activeManuscriptId, activeManuscriptByWorld, activeNodeByManuscript };
  }),
  /** 设置全局当前活动书稿并同步其主世界活跃映射。 */
  setCurrentManuscript: (manuscriptId) => set((state) => {
    const target = state.manuscripts.find((item) => item.id === manuscriptId);
    if (!target) return state;
    const worldIds = getManuscriptWorldIds(target);
    const nextByWorld = { ...state.activeManuscriptByWorld };
    for (const worldId of worldIds) nextByWorld[worldId] = manuscriptId;
    return { activeManuscriptId: manuscriptId, activeManuscriptByWorld: nextByWorld };
  }),
  /** 设置指定世界对应的活动书稿（同时更新全局当前书稿指针）。 */
  setActiveManuscript: (worldId, manuscriptId) => set((state) => ({
    activeManuscriptId: manuscriptId,
    activeManuscriptByWorld: worldId
      ? { ...state.activeManuscriptByWorld, [worldId]: manuscriptId }
      : state.activeManuscriptByWorld,
  })),
  /** 将指定世界关联进目标书稿（支持多个书稿共享同一个世界）。 */
  linkWorldToManuscript: (manuscriptId, worldId) => set((state) => {
    if (!worldId.trim()) return state;
    const now = new Date().toISOString();
    return {
      manuscripts: state.manuscripts.map((manuscript) => {
        if (manuscript.id !== manuscriptId) return manuscript;
        const currentIds = getManuscriptWorldIds(manuscript);
        if (currentIds.includes(worldId)) return manuscript;
        const nextIds = [...currentIds, worldId];
        return {
          ...manuscript,
          worldId: manuscript.worldId || worldId,
          worldIds: nextIds,
          updatedAt: now,
        };
      }),
      activeManuscriptByWorld: { ...state.activeManuscriptByWorld, [worldId]: manuscriptId },
    };
  }),
  /** 从指定书稿中移除与某世界的关联，并清空该书稿内指向该世界的节点绑定。 */
  unlinkWorldFromManuscript: (manuscriptId, worldId) => set((state) => {
    const now = new Date().toISOString();
    const nextByWorld = { ...state.activeManuscriptByWorld };
    if (nextByWorld[worldId] === manuscriptId) delete nextByWorld[worldId];
    return {
      manuscripts: state.manuscripts.map((manuscript) => {
        if (manuscript.id !== manuscriptId) return manuscript;
        const remaining = getManuscriptWorldIds(manuscript).filter((item) => item !== worldId);
        return {
          ...manuscript,
          worldId: remaining[0] ?? "",
          worldIds: remaining,
          updatedAt: now,
        };
      }),
      nodes: state.nodes.map((node) =>
        node.manuscriptId === manuscriptId && node.worldId === worldId
          ? { ...node, worldId: null, updatedAt: now }
          : node,
      ),
      activeManuscriptByWorld: nextByWorld,
    };
  }),
  /** 在世界被永久删除后清理所有书稿及章节节点对该世界 ID 的残留引用。 */
  removeWorldFromAllManuscripts: (worldId) => set((state) => {
    const now = new Date().toISOString();
    const nextByWorld = { ...state.activeManuscriptByWorld };
    delete nextByWorld[worldId];
    return {
      manuscripts: state.manuscripts.map((manuscript) => {
        const currentIds = getManuscriptWorldIds(manuscript);
        if (!currentIds.includes(worldId) && manuscript.worldId !== worldId) return manuscript;
        const remaining = currentIds.filter((item) => item !== worldId);
        return {
          ...manuscript,
          worldId: remaining[0] ?? "",
          worldIds: remaining,
          updatedAt: now,
        };
      }),
      nodes: state.nodes.map((node) =>
        node.worldId === worldId ? { ...node, worldId: null, updatedAt: now } : node,
      ),
      activeManuscriptByWorld: nextByWorld,
    };
  }),
  createNode: (manuscriptId, parentId, kind, rawTitle) => {
    const state = get();
    if (!state.manuscripts.some((item) => item.id === manuscriptId)) throw new Error("Manuscript no longer exists.");
    if (parentId && !state.nodes.some((node) => node.id === parentId && node.manuscriptId === manuscriptId)) throw new Error("Section parent no longer belongs to this manuscript.");
    const nodeId = id(kind);
    const now = new Date().toISOString();
    set((state) => {
      const siblings = state.nodes.filter((node) => node.manuscriptId === manuscriptId && node.parentId === parentId);
      const order = siblings.reduce((next, node) => Math.max(next, node.order + 1), 0);
      const node: ManuscriptNode = { id: nodeId, manuscriptId, parentId, kind, title: rawTitle.trim(), synopsis: "", content: EMPTY_MANUSCRIPT_DOCUMENT, wordCount: 0, order, status: "idea", povEntryId: null, characterEntryIds: [], locationEntryIds: [], timelineItemIds: [], createdAt: now, updatedAt: now };
      return { nodes: [...state.nodes, node], activeNodeByManuscript: { ...state.activeNodeByManuscript, [manuscriptId]: nodeId }, manuscripts: state.manuscripts.map((item) => item.id === manuscriptId ? { ...item, updatedAt: now } : item) };
    });
    return nodeId;
  },
  setActiveNode: (manuscriptId, nodeId) => set((state) => ({ activeNodeByManuscript: { ...state.activeNodeByManuscript, [manuscriptId]: nodeId } })),
  updateNode: (nodeId, patch) => set((state) => {
    const now = new Date().toISOString();
    const target = state.nodes.find((node) => node.id === nodeId);
    return { nodes: state.nodes.map((node) => node.id === nodeId ? { ...node, ...patch, wordCount: patch.content === undefined ? node.wordCount : countManuscriptWords(patch.content), title: patch.title ?? node.title, updatedAt: now } : node), manuscripts: target ? state.manuscripts.map((item) => item.id === target.manuscriptId ? { ...item, updatedAt: now } : item) : state.manuscripts };
  }),
  moveNode: (nodeId, direction) => set((state) => {
    const node = state.nodes.find((item) => item.id === nodeId);
    if (!node) return state;
    const siblings = state.nodes
      .filter((item) => item.manuscriptId === node.manuscriptId && item.parentId === node.parentId)
      .sort((a, b) => a.order - b.order);
    const index = siblings.findIndex((item) => item.id === nodeId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= siblings.length) return state;
    siblings.splice(index, 1);
    siblings.splice(targetIndex, 0, node);
    // Normalize persisted ties as well as newly created sibling positions.
    const orders = new Map(siblings.map((item, order) => [item.id, order]));
    const now = new Date().toISOString();
    return {
      nodes: state.nodes.map((item) => orders.has(item.id) ? { ...item, order: orders.get(item.id)! } : item),
      manuscripts: state.manuscripts.map((item) => item.id === node.manuscriptId ? { ...item, updatedAt: now } : item),
    };
  }),
  reorderNode: (nodeId, targetId) => set((state) => {
    if (nodeId === targetId) return state;
    const node = state.nodes.find((item) => item.id === nodeId);
    const target = state.nodes.find((item) => item.id === targetId);
    if (!node || !target || node.manuscriptId !== target.manuscriptId || node.parentId !== target.parentId) return state;
    const siblings = state.nodes
      .filter((item) => item.manuscriptId === node.manuscriptId && item.parentId === node.parentId)
      .sort((a, b) => a.order - b.order)
      .filter((item) => item.id !== node.id);
    const targetIndex = siblings.findIndex((item) => item.id === target.id);
    siblings.splice(targetIndex, 0, node);
    const orders = new Map(siblings.map((item, index) => [item.id, index]));
    const now = new Date().toISOString();
    return { nodes: state.nodes.map((item) => orders.has(item.id) ? { ...item, order: orders.get(item.id)! } : item), manuscripts: state.manuscripts.map((item) => item.id === node.manuscriptId ? { ...item, updatedAt: now } : item) };
  }),
  restoreNodes: (restoredNodes) => set((state) => {
    const existing = new Set(state.nodes.map((node) => node.id));
    const available = new Map(state.nodes.map((node) => [node.id, node.manuscriptId]));
    const manuscripts = new Set(state.manuscripts.map((item) => item.id));
    const restored: ManuscriptNode[] = [];
    // Undo may outlive its manuscript or parent section. Never persist invisible orphans.
    for (let changed = true; changed;) {
      changed = false;
      for (const node of restoredNodes) {
        if (existing.has(node.id) || !manuscripts.has(node.manuscriptId)) continue;
        if (node.parentId && available.get(node.parentId) !== node.manuscriptId) continue;
        existing.add(node.id);
        available.set(node.id, node.manuscriptId);
        restored.push(node);
        changed = true;
      }
    }
    const nodes = [...state.nodes, ...restored];
    const activeNodeByManuscript = { ...state.activeNodeByManuscript };
    const root = restored.find((node) => !restored.some((candidate) => candidate.id === node.parentId));
    if (root) activeNodeByManuscript[root.manuscriptId] = root.id;
    return { nodes, activeNodeByManuscript };
  }),
  deleteNode: (nodeId) => set((state) => {
    const removed = descendants(state.nodes, nodeId);
    const nodes = state.nodes.filter((node) => !removed.has(node.id));
    const activeNodeByManuscript = { ...state.activeNodeByManuscript };
    for (const [manuscriptId, activeId] of Object.entries(activeNodeByManuscript)) if (removed.has(activeId)) activeNodeByManuscript[manuscriptId] = nodes.find((node) => node.manuscriptId === manuscriptId)?.id ?? "";
    return { nodes, activeNodeByManuscript };
  }),
}), { name: "world-studio.manuscripts.v1", storage: manuscriptPersistStorage as unknown as PersistStorage<ManuscriptStore>, version: 1 }));
