import { Marked, type MarkedToken, type Token } from "marked";
import { createEntryDocument, MAX_ENTRY_DOCUMENT_DEPTH, measureEntryDocument, type EntryDocumentNode } from "../entries/utils/entryDocument";

const markdown = new Marked({ gfm: true });
type Mark = NonNullable<EntryDocumentNode["marks"]>[number];

/** 将本地 Markdown 文本词法解析为受控编辑器文档节点数组，拒绝原始 HTML 与非法资源。 */
export function localMarkdownToNodes(value: string, allowedAssetIds: Set<string>): EntryDocumentNode[] {
  if (value.length > 200_000) throw new Error("local-file-too-large");
  /** 校验当前递归解析深度是否超过文档最大嵌套限制。 */
  const checkDepth = (depth: number) => { if (depth > MAX_ENTRY_DOCUMENT_DEPTH) throw new Error("local-document-too-deep"); };
  /** 递归将行内 Markdown Token 转换为带样式标记的编辑器节点。 */
  const inline = (tokens: Token[], marks: Mark[] = [], depth = 0): EntryDocumentNode[] => {
    checkDepth(depth);
    return (tokens as MarkedToken[]).flatMap((token): EntryDocumentNode[] => {
      // Marked emits these in both tight and loose task lists; the item owns checked state.
      if (token.type === "checkbox") return [];
      if (token.type === "strong" || token.type === "em" || token.type === "del") return inline(token.tokens, [...marks, { type: token.type === "strong" ? "bold" : token.type === "em" ? "italic" : "strike" }], depth + 1);
      if (token.type === "link") {
        if (!/^(?:https?:\/\/|mailto:|\/|#)/iu.test(token.href)) throw new Error("unsupported-local-link");
        return inline(token.tokens, [...marks, { type: "link", attrs: { href: token.href } }], depth + 1);
      }
      if (token.type === "image") {
        const id = token.href.match(/^world-studio-asset:\/\/(.+)$/u)?.[1];
        if (!id || !allowedAssetIds.has(id)) throw new Error("unsupported-local-image");
        return [{ type: "assetImage", attrs: { assetId: id, alt: token.text, title: token.title ?? "" } }];
      }
      if (token.type === "br") return [{ type: "hardBreak" }];
      if (token.type === "codespan") return [{ type: "text", text: token.text, marks: [...marks, { type: "code" }] }];
      if (token.type === "text" && token.tokens) return inline(token.tokens, marks, depth + 1);
      if (token.type === "text" || token.type === "escape") return token.text ? [{ type: "text", text: token.text, marks: marks.length ? marks : undefined }] : [];
      throw new Error("unsupported-local-markdown");
    });
  };
  /** 将包含块级图片节点的行内片段拆分为独立的段落与图片块。 */
  const paragraph = (content: EntryDocumentNode[]): EntryDocumentNode[] => {
    const blocks: EntryDocumentNode[] = [];
    let span: EntryDocumentNode[] = [];
    for (const node of content) {
      if (node.type === "assetImage") {
        if (span.length) blocks.push({ type: "paragraph", content: span });
        blocks.push(node); span = [];
      } else span.push(node);
    }
    if (span.length) blocks.push({ type: "paragraph", content: span });
    return blocks;
  };
  /** 递归将块级 Markdown Token 转换为编辑器块级节点。 */
  const blocks = (tokens: Token[], depth = 0): EntryDocumentNode[] => {
    checkDepth(depth);
    return (tokens as MarkedToken[]).flatMap((token): EntryDocumentNode[] => {
      if (token.type === "space" || token.type === "def" || token.type === "checkbox") return [];
      if (token.type === "paragraph" || token.type === "text") return paragraph(inline(token.tokens ?? markdown.Lexer.lexInline(token.text), [], depth + 1));
      if (token.type === "heading") return [{ type: "heading", attrs: { level: Math.min(3, token.depth) }, content: inline(token.tokens, [], depth + 1) }];
      if (token.type === "blockquote") return [{ type: "blockquote", content: blocks(token.tokens, depth + 1) }];
      if (token.type === "hr") return [{ type: "horizontalRule" }];
      if (token.type === "code") return [{ type: "codeBlock", attrs: { language: token.lang ?? null }, content: token.text ? [{ type: "text", text: token.text }] : [] }];
      if (token.type === "list") {
        const tasks = token.items.every((item) => item.task);
        return [{ type: tasks ? "taskList" : token.ordered ? "orderedList" : "bulletList", attrs: token.ordered ? { start: token.start || 1 } : undefined, content: token.items.map((item) => ({ type: tasks ? "taskItem" : "listItem", attrs: tasks ? { checked: item.checked === true } : undefined, content: blocks(item.tokens, depth + 1) })) }];
      }
      if (token.type === "table") {
        return [{ type: "table", content: [token.header, ...token.rows].map((row, index) => ({ type: "tableRow", content: row.map((cell) => ({ type: index === 0 ? "tableHeader" : "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: paragraph(inline(cell.tokens, [], depth + 1)) })) })) }];
      }
      throw new Error("unsupported-local-markdown");
    });
  };
  const content = blocks(markdown.lexer(value));
  if (!measureEntryDocument({ type: "doc", content }).withinLimits) throw new Error("local-file-too-large");
  return content;
}

/** 将本地 Markdown 文本解析并封装为完整的词条文档对象。 */
export function localMarkdownToDocument(value: string, allowedAssetIds = new Set<string>()) {
  return createEntryDocument({ type: "doc", content: localMarkdownToNodes(value, allowedAssetIds) });
}
