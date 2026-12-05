import { entryContentToMarkdown } from "../entries/utils/entryDocument";
import type { Manuscript, ManuscriptNode } from "./types";

/** 获取指定父节点下按 order 升序排列的子节点列表。 */
function orderedChildren(nodes: ManuscriptNode[], parentId: string | null) {
  return nodes.filter((node) => node.parentId === parentId).sort((a, b) => a.order - b.order);
}

/** 将整部手稿及其层级节点树序列化为 Markdown 文本。 */
export function manuscriptToMarkdown(manuscript: Manuscript, allNodes: ManuscriptNode[]) {
  const nodes = allNodes.filter((node) => node.manuscriptId === manuscript.id);
  const lines = [`# ${manuscript.title}`];
  if (manuscript.synopsis) lines.push("", manuscript.synopsis);
  /** 递归将单个手稿节点及其子节点追加到 Markdown 行数组。 */
  const append = (node: ManuscriptNode, depth: number) => {
    const level = Math.min(6, depth + 2);
    lines.push("", `${"#".repeat(level)} ${node.title}`);
    if (node.synopsis) lines.push("", `> ${node.synopsis}`);
    if (node.kind !== "volume") {
      const body = entryContentToMarkdown(node.content).trim();
      if (body) lines.push("", body);
    }
    for (const child of orderedChildren(nodes, node.id)) append(child, depth + 1);
  };
  for (const root of orderedChildren(nodes, null)) append(root, 0);
  return `${lines.join("\n").trim()}\n`;
}

/** 导出手稿为 Markdown 文件并触发浏览器下载。 */
export function downloadManuscriptMarkdown(manuscript: Manuscript, nodes: ManuscriptNode[]) {
  const blob = new Blob([manuscriptToMarkdown(manuscript, nodes)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${manuscript.title.replace(/[\\/:*?"<>|]/gu, "-") || "manuscript"}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
