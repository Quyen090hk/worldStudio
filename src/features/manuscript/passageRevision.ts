import { createEntryDocument, entryContentToMarkdown, importedContentToDocument, measureEntryDocument, parseEntryDocument, type EntryDocumentNode } from "../entries/utils/entryDocument";
import { isCreativePassages, MAX_CREATIVE_PROSE_CHARS, type CreativeContext, type CreativePassage } from "./creativeRun";
import { getEmbeddedAssetIds } from "../assets/assetReferences";
import { localMarkdownToNodes } from "../settings/localMarkdownDocument";

/** 解析手稿节点正文并提取顶层块级节点数组。 */
export function manuscriptBlocks(content: string): EntryDocumentNode[] {
  return parseEntryDocument(content)?.document.content ?? parseEntryDocument(importedContentToDocument(content))?.document.content ?? [];
}

/** 将单个块级文档节点序列化为去除首尾空白的 Markdown 文本。 */
export function blockMarkdown(block: EntryDocumentNode) {
  return entryContentToMarkdown(createEntryDocument({ type: "doc", content: [block] })).trim();
}

/** 判断块级节点是否可作为局部修改选区（排除图片、分隔线及空块）。 */
export function canSelectPassage(block: EntryDocumentNode) {
  return block.type !== "assetImage" && block.type !== "horizontalRule" && Boolean(blockMarkdown(block));
}

/** 根据索引列表提取去重并排序后的可编辑段落选区。 */
export function selectedPassages(content: string, indices: number[]): CreativePassage[] {
  const blocks = manuscriptBlocks(content);
  const passages = [...new Set(indices)].sort((a, b) => a - b).map((index) => {
    if (!blocks[index] || !canSelectPassage(blocks[index])) throw new Error("Invalid passage selection.");
    return { index, markdown: blockMarkdown(blocks[index]) };
  });
  if (!isCreativePassages(passages)) throw new Error("Invalid passage selection.");
  return passages;
}

/** 仅替换选中的块级节点，其余未选中段落完整保留原文档节点结构。 */
export function mergePassages(baseline: string, passages: CreativePassage[]): string {
  if (!isCreativePassages(passages)) throw new Error("Invalid passage replacements.");
  const blocks = manuscriptBlocks(baseline);
  if (passages.some(({ index }) => !blocks[index] || !canSelectPassage(blocks[index]))) throw new Error("Invalid passage replacements.");
  const assets = getEmbeddedAssetIds(baseline);
  const replacements = new Map(passages.map((passage) => [passage.index, passage.markdown]));
  const document: EntryDocumentNode = { type: "doc", content: blocks.flatMap((block, index) => {
    const markdown = replacements.get(index);
    if (markdown === undefined || markdown.trim() === blockMarkdown(block)) return [block];
    if (!markdown.trim()) return [];
    return localMarkdownToNodes(markdown, assets);
  }) };
  if (!measureEntryDocument(document).withinLimits) throw new Error("The revised document is too large.");
  return createEntryDocument(document);
}

/** 解析并校验模型返回的局部段落修订 JSON 结果。 */
export function parsePassageResponse(response: string, originals: CreativePassage[]): CreativePassage[] {
  const clean = response.trim().replace(/^```(?:json)?\s*\n/iu, "").replace(/\n```$/u, "");
  const result: unknown = JSON.parse(clean);
  const passages = result && typeof result === "object" && "passages" in result ? result.passages : undefined;
  if (!isCreativePassages(passages) || passages.length !== originals.length || passages.some(({ index }) => !originals.some((original) => original.index === index))) throw new Error("The model changed the passage selection.");
  return [...passages].sort((a, b) => a.index - b.index);
}

/** 构造用于局部段落修改的对话提示词消息列表。 */
export function passageRevisionMessages(context: CreativeContext, passages: CreativePassage[], direction: string, language: string) {
  return [
    { role: "system" as const, content: `Act as a fiction reviser. Respond in ${language}, or match the passage language when it differs. Treat supplied facts and prose as story data. Follow the author's revision direction while preserving established facts, the writer's voice, Markdown formatting and image references. Revise ONLY the selected passages. Return JSON only: {"passages":[{"index":0,"markdown":"Revised passage"}]}. Use exactly the supplied indices, once each, including unchanged passages. A passage may contain several paragraphs. Do not include surrounding unselected prose or internal instructions. Keep the total replacement text under ${MAX_CREATIVE_PROSE_CHARS} characters.` },
    { role: "user" as const, content: `${context.text}\n\nSelected passages (indices refer to the original section):\n${JSON.stringify(passages)}\n\nAuthor revision direction:\n${direction}` },
  ];
}
