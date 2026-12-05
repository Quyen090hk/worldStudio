import type { ManuscriptNode, ManuscriptNodeStatus } from "./types";

export type CreativeScope = "chapter" | "selection";

/** 判断创作运行记录是否属于划词或段落局部修改。 */
export function isSelectionRun(run: CreativeRun | undefined) {
  return !!(run?.selection || run?.passages);
}

/** 将旧版存放在全章槽位中的局部修改提案迁移至 selectionRun，避免丢失数据。 */
export function separateCreativeRuns(node: ManuscriptNode): ManuscriptNode {
  return isSelectionRun(node.creativeRun)
    ? { ...node, selectionRun: node.selectionRun ?? node.creativeRun, creativeRun: undefined }
    : node;
}

export type CreativeSource = { kind: "world" | "manuscript" | "section" | "entry" | "timeline" | "previous"; id: string; title: string };

export type CreativeContext = {
  text: string;
  sources: CreativeSource[];
  fingerprint: string;
};

export const MAX_SECTION_CONTEXT_CHARS = 12_000;
export const MAX_CREATIVE_PROSE_CHARS = 40_000;

export type CreativePassage = { index: number; markdown: string };
export type CreativeSelection = { from: number; to: number; content: string };

/** 校验未知值是否为合法的创作段落选区数组。 */
export function isCreativePassages(value: unknown): value is CreativePassage[] {
  if (!Array.isArray(value) || !value.length || value.length > 100) return false;
  const indices = new Set<number>();
  let length = 0;
  return value.every((passage) => {
    if (!passage || Object.keys(passage).length !== 2 || !Number.isInteger(passage.index) || passage.index < 0 || passage.index >= 20_000 || indices.has(passage.index) || typeof passage.markdown !== "string") return false;
    indices.add(passage.index);
    length += passage.markdown.length;
    return length <= MAX_CREATIVE_PROSE_CHARS;
  });
}

export type CreativeRun = {
  id: string;
  worldId: string;
  manuscriptId: string;
  nodeId: string;
  createdAt: string;
  baselineContent: string;
  baselineStatus: ManuscriptNodeStatus;
  context: CreativeContext;
  guidance?: string;
  candidate?: string;
  /** Exact text reviewed; editing the candidate invalidates this review. */
  auditedCandidate?: string;
  plan?: string;
  draft?: string;
  /** Model findings, editable by the author as revision direction. */
  audit?: string;
  revision?: string;
  /** Legacy block selections remain resumable after the move to text selection. */
  passages?: CreativePassage[];
  /** Exact editor range and document captured when the author selects text. */
  selection?: CreativeSelection;
  selectedRevision?: string;
  error?: string;
  acceptedContent?: string;
  acceptedAt?: string;
  acceptedStatus?: ManuscriptNodeStatus;
};

/** 校验未知值是否符合 CreativeRun 持久化结构与字段约束。 */
export function isCreativeRun(value: unknown): value is CreativeRun {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const run = value as Record<string, unknown>;
  const strings = ["id", "worldId", "manuscriptId", "nodeId", "createdAt", "baselineContent"];
  const optional = ["guidance", "candidate", "auditedCandidate", "plan", "draft", "audit", "revision", "error", "acceptedContent", "acceptedAt", "selectedRevision"];
  const allowed = [...strings, ...optional, "baselineStatus", "acceptedStatus", "context", "passages", "selection"];
  if (Object.keys(run).some((key) => !allowed.includes(key))) return false;
  if (run.passages !== undefined && !isCreativePassages(run.passages)) return false;
  if (run.selection !== undefined) {
    const selection = run.selection as CreativeSelection | null;
    if (!selection || Object.keys(selection).length !== 3 || !Number.isInteger(selection.from) || !Number.isInteger(selection.to) || selection.from < 0 || selection.to <= selection.from || selection.to > 2_000_000 || typeof selection.content !== "string" || selection.content.length > 2_000_000) return false;
    if (run.passages) return false;
  }
  if (!strings.every((key) => typeof run[key] === "string" && run[key].length <= 2_000_000)) return false;
  if (!optional.every((key) => run[key] === undefined || (typeof run[key] === "string" && run[key].length <= (key === "acceptedContent" ? 2_000_000 : 100_000)))) return false;
  const statuses = ["idea", "outline", "draft", "revised", "final"];
  if (typeof run.baselineStatus !== "string" || !statuses.includes(run.baselineStatus)) return false;
  if (run.acceptedStatus !== undefined && (typeof run.acceptedStatus !== "string" || !statuses.includes(run.acceptedStatus))) return false;
  if (Boolean(run.acceptedContent) !== Boolean(run.acceptedAt)) return false;
  const context = run.context as CreativeContext | undefined;
  // Historical contexts may grow when imported resource IDs are rebound.
  // New contexts are still composed within a 32,000 character budget.
  return Boolean(context && typeof context.text === "string" && context.text.length <= 100_000 && typeof context.fingerprint === "string" && Array.isArray(context.sources) && context.sources.length <= 100 && context.sources.every((source) => source && ["world", "manuscript", "section", "entry", "timeline", "previous"].includes(source.kind) && typeof source.id === "string" && typeof source.title === "string"));
}
