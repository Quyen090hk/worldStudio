import type { CreativeRun } from "./creativeRun";

export type ManuscriptStatus = "planning" | "drafting" | "revising" | "complete";
export type ManuscriptNodeKind = "volume" | "chapter" | "scene";
export type ManuscriptNodeStatus = "idea" | "outline" | "draft" | "revised" | "final";

export type Manuscript = {
  id: string;
  worldId: string;
  /** 该书稿关联/包含的所有世界 ID 列表（支持多世界共享引用）。 */
  worldIds?: string[];
  title: string;
  synopsis: string;
  status: ManuscriptStatus;
  targetWordCount: number | null;
  createdAt: string;
  updatedAt: string;
};

export type ManuscriptNode = {
  id: string;
  manuscriptId: string;
  parentId: string | null;
  kind: ManuscriptNodeKind;
  /** 可选绑定的所属世界 ID（留空则沿用父级或当前工作世界）。 */
  worldId?: string | null;
  title: string;
  synopsis: string;
  content: string;
  wordCount?: number;
  /** Full-section proposal and recovery snapshot. */
  creativeRun?: CreativeRun;
  /** Selection proposals are stored separately from full-section work. */
  selectionRun?: CreativeRun;
  order: number;
  status: ManuscriptNodeStatus;
  povEntryId: string | null;
  characterEntryIds: string[];
  locationEntryIds: string[];
  timelineItemIds: string[];
  createdAt: string;
  updatedAt: string;
};
