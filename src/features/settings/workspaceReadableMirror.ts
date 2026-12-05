import type { Entry, EntryType } from "../entries/types";
import { entryContentToMarkdown } from "../entries/utils/entryDocument";
import { manuscriptToMarkdown } from "../manuscript/manuscriptExport";
import type { WorkspaceBackup } from "./workspaceBackup";
import { contentHash } from "./workspaceSyncDiff";
import type { ManuscriptNode } from "../manuscript/types";
import { createEntryDocument, importedContentToDocument, measureEntryDocument, parseEntryDocument, type EntryDocumentNode } from "../entries/utils/entryDocument";
import { localMarkdownToNodes } from "./localMarkdownDocument";

const folders: Record<EntryType, string> = {
  Character: "characters",
  Location: "locations",
  Organization: "organizations",
  Item: "items",
  Event: "events",
};

/** 将字符串序列化为 JSON 安全的引号文本格式。 */
function quoted(value: string) {
  return JSON.stringify(value);
}

/** 生成去除非法文件名字符并包含编码 ID 的本地镜像 Markdown 文件名。 */
export function safeMirrorFileName(title: string, id: string) {
  const slug = title
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*]/gu, "-")
    .split("")
    .map((character) => character.charCodeAt(0) < 32 ? "-" : character)
    .join("")
    .replace(/[. ]+$/gu, "")
    .trim()
    .slice(0, 80) || "untitled";
  const safeId = encodeURIComponent(id).replaceAll(".", "%2E");
  return `${slug}--${safeId}.md`;
}

/** 将词条数据序列化为带 JSON Frontmatter 的可读 Markdown 文本。 */
export function entryToReadableMarkdown(entry: Entry) {
  const frontmatter = [
    "---",
    `id: ${quoted(entry.id)}`,
    `type: ${quoted(entry.type)}`,
    `createdAt: ${quoted(entry.createdAt)}`,
    `updatedAt: ${quoted(entry.updatedAt)}`,
    `tags: ${JSON.stringify(entry.tags)}`,
    `summary: ${quoted(entry.summary)}`,
    `properties: ${JSON.stringify(entry.properties ?? [])}`,
    "---",
  ].join("\n");
  return `${frontmatter}\n\n# ${entry.title}\n\n${entryContentToMarkdown(entry.content).trim()}\n`;
}

export type ReadableMirrorFile = { path: string; content: string; id?: string; kind?: "entry" | "section" | "generated" };

/** 将手稿章节节点序列化为带 Frontmatter 的可读 Markdown 文本。 */
export function sectionToReadableMarkdown(node: ManuscriptNode) {
  return `---\nid: ${quoted(node.id)}\nmanuscriptId: ${quoted(node.manuscriptId)}\nkind: ${quoted(node.kind)}\nsynopsis: ${quoted(node.synopsis)}\nstatus: ${quoted(node.status)}\n---\n\n# ${node.title}\n\n${entryContentToMarkdown(node.content).trim()}\n`;
}

/** 解析可读镜像 Markdown 文本，仅接受 JSON 标量/数组 Frontmatter 值而不解析可执行 YAML。 */
export function parseReadableMarkdown(text: string) {
  if (text.length > 300_000) throw new Error("local-file-too-large");
  const normalized = text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n\s*# ([^\n]+)\n?([\s\S]*)$/u);
  if (!match) throw new Error("invalid-local-document");
  const metadata: Record<string, unknown> = {};
  for (const line of match[1].split("\n")) {
    const field = line.match(/^([a-zA-Z]+):\s*(.*)$/u);
    if (!field || Object.hasOwn(metadata, field[1])) throw new Error("invalid-local-document");
    metadata[field[1]] = JSON.parse(field[2]) as unknown;
  }
  const title = match[2].trim();
  if (!title || title.length > 120) throw new Error("invalid-local-document");
  return { metadata, title, body: match[3].trim() };
}

/** 在本地 Markdown 段落变更时保留未改动的原始编辑器块级节点及其资产引用。 */
export function mergeLocalMarkdownContent(original: string, markdown: string) {
  const parsed = parseEntryDocument(original) ?? parseEntryDocument(importedContentToDocument(original));
  const text = markdown.trim();
  if (entryContentToMarkdown(original).trim() === text) return original;
  const nodes: EntryDocumentNode[] = [];
  const allowedAssets = new Set<string>();
  /** 递归收集原文档中已引用的合法资源 ID 白名单。 */
  const collectAssets = (node: EntryDocumentNode) => {
    if (node.type === "assetImage" && typeof node.attrs?.assetId === "string") allowedAssets.add(node.attrs.assetId);
    node.content?.forEach(collectAssets);
  };
  if (parsed) collectAssets(parsed.document);
  /** 将变更后的 Markdown 片段解析为节点并追加到结果节点列表。 */
  const append = (part: string) => {
    if (part.trim()) nodes.push(...localMarkdownToNodes(part, allowedAssets));
  };
  let cursor = 0;
  for (const block of parsed?.document.content ?? []) {
    const value = entryContentToMarkdown(createEntryDocument({ type: "doc", content: [block] })).trim();
    if (!value) continue;
    let index = text.indexOf(value, cursor);
    while (index >= 0) {
      const end = index + value.length;
      if ((index === 0 || text.slice(index - 2, index) === "\n\n") && (end === text.length || text.slice(end, end + 2) === "\n\n")) break;
      index = text.indexOf(value, index + 1);
    }
    if (index < 0) continue;
    append(text.slice(cursor, index));
    nodes.push(block);
    cursor = index + value.length;
  }
  append(text.slice(cursor));
  const document = { type: "doc", content: nodes.length ? nodes : [{ type: "paragraph" }] };
  if (!measureEntryDocument(document).withinLimits) throw new Error("local-file-too-large");
  return createEntryDocument(document);
}

/** 解析本地编辑后的词条 Markdown 文件并与原词条结构合并校验。 */
export function parseLocalEntry(text: string, original: Entry): Entry {
  const { metadata, title, body } = parseReadableMarkdown(text);
  if (metadata.id !== original.id || metadata.type !== original.type || typeof metadata.summary !== "string" || metadata.summary.length > 500 || !Array.isArray(metadata.tags) || metadata.tags.length > 24 || !metadata.tags.every((tag) => typeof tag === "string" && tag.length <= 120) || !Array.isArray(metadata.properties)) throw new Error("invalid-local-document");
  // Property schemas, media attachments, and IDs stay in the application; local edits change values only.
  const properties = (original.properties ?? []).map((property) => {
    const local = (metadata.properties as Record<string, unknown>[]).find((item) => item && item.id === property.id);
    if (!local || local.type !== property.type || (typeof local.value !== "string" && !(Array.isArray(local.value) && local.value.every((value) => typeof value === "string")))) throw new Error("invalid-local-document");
    return { ...property, value: local.value as string | string[] };
  });
  return { ...original, title, summary: metadata.summary, tags: metadata.tags as string[], properties, content: mergeLocalMarkdownContent(original.content, body) };
}

/** 解析本地编辑后的手稿章节 Markdown 文件并返回可更新的章节字段。 */
export function parseLocalSection(text: string, original: ManuscriptNode) {
  const { metadata, title, body } = parseReadableMarkdown(text);
  if (metadata.id !== original.id || metadata.manuscriptId !== original.manuscriptId || metadata.kind !== original.kind || typeof metadata.synopsis !== "string" || metadata.synopsis.length > 2000 || !["idea", "outline", "draft", "revised", "final"].includes(String(metadata.status))) throw new Error("invalid-local-document");
  return { title, synopsis: metadata.synopsis, status: metadata.status as ManuscriptNode["status"], content: mergeLocalMarkdownContent(original.content, body) };
}

/** 生成旧版 v2 格式的可读镜像清单对象。 */
export function createReadableMirrorManifest(files: ReadableMirrorFile[], entries: Entry[], generatedAt: string) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return {
    version: 2,
    generatedAt,
    paths: files.map((file) => file.path),
    entries: files
      .filter((file) => file.path.startsWith("entries/") && file.path.endsWith(".md"))
      .map((file) => {
        const id = file.id ?? decodeURIComponent(file.path.match(/--(.+)\.md$/u)?.[1] ?? "");
        return { id, path: file.path, hash: contentHash(file.content), updatedAt: byId.get(id)?.updatedAt ?? null };
      })
      .filter((item) => item.id),
  };
}

/** 根据工作区备份构建全部词条、手稿、章节及索引的可读镜像文件列表。 */
export function createReadableMirrorFiles(backup: WorkspaceBackup): ReadableMirrorFile[] {
  const manuscripts = backup.data.manuscripts ?? {
    items: [],
    nodes: [],
    activeManuscriptByWorld: {},
    activeNodeByManuscript: {},
  };
  const entryFiles = backup.data.entries.map((entry) => ({
    path: `entries/${folders[entry.type]}/${safeMirrorFileName(entry.title, entry.id)}`,
    content: entryToReadableMarkdown(entry),
    id: entry.id, kind: "entry" as const,
  }));
  const manuscriptFiles = manuscripts.items.map((manuscript) => ({
    path: `manuscripts/${safeMirrorFileName(manuscript.title, manuscript.id)}`,
    content: manuscriptToMarkdown(manuscript, manuscripts.nodes),
    id: manuscript.id, kind: "generated" as const,
  }));
  const sectionFiles = manuscripts.nodes.filter((node) => node.kind !== "volume").map((node) => ({
    path: `manuscripts/sections/${encodeURIComponent(node.manuscriptId).replaceAll(".", "%2E")}/${safeMirrorFileName(node.title, node.id)}`,
    content: sectionToReadableMarkdown(node), id: node.id, kind: "section" as const,
  }));
  return [
    ...entryFiles,
    ...manuscriptFiles,
    ...sectionFiles,
    {
      path: "entries/index.json",
      content: JSON.stringify({
        entries: backup.data.entries.map((entry) => ({ id: entry.id, title: entry.title, type: entry.type, path: `entries/${folders[entry.type]}/${safeMirrorFileName(entry.title, entry.id)}` })),
      }, null, 2),
    },
    {
      path: "manuscripts/index.json",
      content: JSON.stringify({
        manuscripts: manuscripts.items.map((manuscript) => ({
          id: manuscript.id,
          title: manuscript.title,
          path: `manuscripts/${safeMirrorFileName(manuscript.title, manuscript.id)}`,
        })),
      }, null, 2),
    },
  ];
}
