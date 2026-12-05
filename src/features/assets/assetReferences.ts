import type { Entry } from "../entries/types";
import { createEntryDocument, parseEntryDocument, type EntryDocumentNode } from "../entries/utils/entryDocument";
import type { ManuscriptNode } from "../manuscript/types";

/** 从编辑器 JSON 文档或 HTML 内容中提取所有嵌入的资源 ID 集合。 */
export function getEmbeddedAssetIds(content: string): Set<string> {
  const ids = new Set<string>();
  const document = parseEntryDocument(content);
  if (document) {
    /** 递归遍历文档节点树以收集嵌入式图片资源 ID。 */
    const visit = (node: EntryDocumentNode) => {
      if (node.type === "assetImage" && typeof node.attrs?.assetId === "string") ids.add(node.attrs.assetId);
      node.content?.forEach(visit);
    };
    visit(document.document);
  } else {
    for (const match of content.matchAll(/data-asset-id\s*=\s*["']([^"']+)["']/giu)) ids.add(match[1]);
  }
  return ids;
}

/** 汇总词条正文与媒体配置中引用的全部资源 ID。 */
export function getEntryAssetIds(entry: Pick<Entry, "content" | "media">): Set<string> {
  const ids = getEmbeddedAssetIds(entry.content);
  const media = entry.media;
  if (media?.primaryAssetId) ids.add(media.primaryAssetId);
  if (media?.bannerAssetId) ids.add(media.bannerAssetId);
  media?.galleryAssetIds?.forEach((id) => ids.add(id));
  if (media?.holographicCard) Object.values(media.holographicCard.layers).forEach((id) => ids.add(id));
  return ids;
}

/** 同步更新编辑器文档与便携式 HTML，移除指定资源引用（Keep the editor document and its portable HTML representation in sync.）。 */
export function removeEmbeddedAsset(content: string, assetId: string): string {
  const envelope = parseEntryDocument(content);
  if (envelope) {
    if (!getEmbeddedAssetIds(content).has(assetId)) return content;
    /** 递归过滤节点树中匹配目标资源 ID 的嵌入图片节点。 */
    const clean = (node: EntryDocumentNode): EntryDocumentNode => ({
      ...node,
      ...(node.content ? { content: node.content.filter((child) => child.type !== "assetImage" || child.attrs?.assetId !== assetId).map(clean) } : {}),
    });
    return createEntryDocument(clean(envelope.document));
  }
  const escaped = assetId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return content.replace(new RegExp(`<figure\\b(?=[^>]*\\bdata-asset-id\\s*=\\s*["']${escaped}["'])[^>]*>[\\s\\S]*?<\\/figure>`, "gi"), "");
}

/** 统计删除指定资源将影响的词条、文稿节点与全息卡片数量。 */
export function getAssetRemovalImpact(assetId: string, entries: Entry[], nodes: ManuscriptNode[]) {
  return {
    entries: entries.filter((entry) => getEntryAssetIds(entry).has(assetId)).length,
    manuscripts: nodes.filter((node) => getEmbeddedAssetIds(node.content).has(assetId)).length,
    cards: entries.filter((entry) => {
      const card = entry.media?.holographicCard;
      return card && [card.layers.subject, card.layers.background, card.layers.text].includes(assetId);
    }).length,
  };
}
