import type { Entry } from "../../features/entries/types";

const contentTextCache = new WeakMap<Entry, string>();
const searchIndexCache = new WeakMap<
  Entry,
  { title: string; summary: string; tags: string[]; searchable: string }
>();
const blockTypes = new Set(["doc", "paragraph", "heading", "blockquote", "listItem", "taskItem", "codeBlock", "tableCell", "tableRow"]);

/** 去除 HTML 标签与常见实体并统一转为小写及单空格，用于搜索匹配归一化。 */
function normalize(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gi, " ")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** 将 HTML 字符串解码并折叠空白为可读纯文本，用于旧格式词条正文提取。 */
function plainText(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** 递归遍历 Tiptap JSON 文档节点并收集读者可见文本及块级分隔空格。 */
function documentText(node: unknown, parts: string[]) {
  if (!node || typeof node !== "object") return;
  const record = node as { type?: unknown; text?: unknown; content?: unknown };
  if (record.type === "text" && typeof record.text === "string") parts.push(record.text);
  if (Array.isArray(record.content)) record.content.forEach((child) => documentText(child, parts));
  if (typeof record.type === "string" && blockTypes.has(record.type)) parts.push(" ");
}

/** 提取词条对读者可见的纯文本正文（兼容 Tiptap JSON 与旧版 HTML/纯文本，结果按对象引用缓存）。 */
export function getEntrySearchText(entry: Entry) {
  const cached = contentTextCache.get(entry);
  if (cached !== undefined) return cached;
  let text: string | null = null;
  if (entry.content.trimStart().startsWith("{")) {
    try {
      const parsed = JSON.parse(entry.content) as { format?: unknown; document?: { type?: unknown } };
      if (parsed.format === "tiptap" && parsed.document?.type === "doc") {
        const parts: string[] = [];
        documentText(parsed.document, parts);
        text = parts.join("").replace(/\s+/gu, " ").trim();
      }
    } catch {
      // Legacy plain text and HTML are handled below.
    }
  }
  text ??= plainText(entry.content);
  contentTextCache.set(entry, text);
  return text;
}

/** 根据查询词定位正文命中片段并截取摘要，未命中正文时回退到词条简介或全文开头。 */
export function getEntrySearchExcerpt(entry: Entry, query: string, length = 110) {
  const body = getEntrySearchText(entry);
  const fallback = entry.summary || body;
  const token = normalize(query).split(" ").find(Boolean);
  if (!token || !body.toLocaleLowerCase().includes(token)) return fallback;
  const index = body.toLocaleLowerCase().indexOf(token);
  const start = Math.max(0, index - Math.floor(length * 0.35));
  const excerpt = body.slice(start, start + length).trim();
  return `${start > 0 ? "…" : ""}${excerpt}${start + length < body.length ? "…" : ""}`;
}

/** 缓存词条归一化后的检索文本与字段，避免在连续按键检索时重复正则清洗全文。 */
function getEntrySearchIndex(entry: Entry) {
  const cached = searchIndexCache.get(entry);
  if (cached) return cached;
  const title = normalize(entry.title);
  const summary = normalize(entry.summary);
  const tags = entry.tags.map(normalize);
  const content = normalize(getEntrySearchText(entry));
  const properties = (entry.properties ?? [])
    .map((property) => `${property.label} ${Array.isArray(property.value) ? property.value.join(" ") : property.value}`)
    .join(" ");
  const searchable = [title, summary, tags.join(" "), properties, content].join(" ");
  const index = { title, summary, tags, searchable };
  searchIndexCache.set(entry, index);
  return index;
}

/** 计算词条对全部查询词项的匹配相关性得分，任一词项缺失时返回 null。 */
function scoreEntry(entry: Entry, tokens: string[]) {
  const { title, summary, tags, searchable } = getEntrySearchIndex(entry);

  if (!tokens.every((token) => searchable.includes(token))) return null;

  return tokens.reduce((score, token) => {
    if (title === token) return score + 120;
    if (title.startsWith(token)) return score + 80;
    if (title.includes(token)) return score + 50;
    if (tags.some((tag) => tag === token)) return score + 35;
    if (tags.some((tag) => tag.includes(token))) return score + 25;
    if (summary.includes(token)) return score + 15;
    return score + 5;
  }, 0);
}

/** 按多词项匹配度、更新时间及标题对词条列表过滤排序；空查询时按最近更新时间返回前 limit 条。 */
export function searchEntries(entries: Entry[], query: string, limit = 8) {
  const normalizedQuery = normalize(query);
  const tokens = normalizedQuery.split(" ").filter(Boolean);

  if (!tokens.length) {
    if (query.trim()) return [];
    return [...entries]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  return entries
    .map((entry) => ({ entry, score: scoreEntry(entry, tokens) }))
    .filter(
      (result): result is { entry: Entry; score: number } =>
        result.score !== null,
    )
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.entry.updatedAt.localeCompare(a.entry.updatedAt) ||
        a.entry.title.localeCompare(b.entry.title),
    )
    .slice(0, limit)
    .map((result) => result.entry);
}
