type DocumentNode = { type?: string; text?: string; content?: DocumentNode[] };

/** 递归提取 TipTap 文档节点中的纯文本内容。 */
function documentText(node: DocumentNode): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(documentText).join(" ");
}

/** 统计手稿内容的字词数量（按汉字单字与非汉字词组累加，兼容 TipTap JSON 与纯文本/HTML）。 */
export function countManuscriptWords(value: string) {
  let text = value;
  try {
    const parsed = JSON.parse(value) as { format?: string; document?: DocumentNode };
    if (parsed.format === "tiptap" && parsed.document?.type === "doc") {
      text = documentText(parsed.document);
    }
  } catch {
    text = value.replace(/<[^>]*>/gu, " ").replace(/&(?:#\d+|#x[\da-f]+|\w+);/giu, " ");
  }
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const otherWords = text.replace(/\p{Script=Han}/gu, " ").match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  return han + otherWords;
}
