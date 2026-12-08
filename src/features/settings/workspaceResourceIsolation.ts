import type { WorkspaceBackup } from "./workspaceBackup";
import { remapCardAssets } from "../entries/holographicCard";
import type { CreativeRun } from "../manuscript/creativeRun";

/** 生成带指定前缀的新资源 ID，用于隔离冲突的二进制资源。 */
function newResourceId(prefix: string) {
  return `${prefix}-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}

/** 替换 HTML 片段中的 `data-asset-id` 属性值为重映射后的新素材 ID。 */
function remapAssetHtml(value: string, assetIds: Map<string, string>) {
  return value.replace(/(data-asset-id\s*=\s*["'])([^"']+)(["'])/giu,
    (match, before: string, id: string, after: string) =>
      assetIds.has(id) ? `${before}${assetIds.get(id)}${after}` : match);
}

/** 递归重映射结构化编辑器 JSON 或旧版 HTML 文档中的素材 ID 引用。 */
function remapAssetContent(value: string, assetIds: Map<string, string>) {
  if (!assetIds.size) return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === "object" && "format" in parsed && parsed.format === "tiptap") {
      /** 遍历 TipTap JSON 节点树并替换素材 ID 与嵌入 HTML 中的引用。 */
      const visit = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(visit);
        if (!node || typeof node !== "object") return node;
        return Object.fromEntries(Object.entries(node).map(([key, child]) => [key,
          key === "assetId" && typeof child === "string" ? assetIds.get(child) ?? child
            : key === "html" && typeof child === "string" ? remapAssetHtml(child, assetIds)
              : visit(child),
        ]));
      };
      return JSON.stringify(visit(parsed));
    }
  } catch {
    // Older documents may be HTML rather than a structured editor document.
  }
  return remapAssetHtml(value, assetIds);
}

/** 当其他世界已占用原始地图或素材 ID 时，为导入工作区的二进制资源分配新 ID 并更新全部引用。 */
export function isolateWorkspaceResources(
  backup: WorkspaceBackup,
  protectedMapIds: Set<string>,
  protectedAssetIds: Set<string>,
): WorkspaceBackup {
  const mapIds = new Map(
    backup.data.atlas.maps
      .filter((map) => protectedMapIds.has(map.id))
      .map((map) => [map.id, newResourceId("map")]),
  );
  const assetIds = new Map(
    backup.data.assetLibrary.items
      .filter((asset) => protectedAssetIds.has(asset.id))
      .map((asset) => [asset.id, newResourceId("asset")]),
  );
  if (!mapIds.size && !assetIds.size) return backup;

  const isolated = structuredClone(backup);
  const data = isolated.data;
  /** 将地图 ID 映射为隔离后的新 ID（未受保护则保持原值）。 */
  const mapId = (value: string) => mapIds.get(value) ?? value;
  /** 将素材 ID 映射为隔离后的新 ID（未受保护则保持原值）。 */
  const assetId = (value: string) => assetIds.get(value) ?? value;
  /** 重映射正文文档内容中的素材 ID 引用。 */
  const content = (value: string) => remapAssetContent(value, assetIds);
  /** 重映射纯文本或 Markdown 中 `world-studio-asset://` 协议的素材引用。 */
  const prose = (value: string | undefined) => value?.replace(/world-studio-asset:\/\/([^\s)]+)/gu, (match, id: string) => assetIds.has(id) ? `world-studio-asset://${assetIds.get(id)}` : match);
  /** 重映射 AI 创作运行记录内所有内容与上下文中的素材 ID 引用。 */
  const creativeRun = (run: CreativeRun | undefined): CreativeRun | undefined => run ? {
    ...run,
    baselineContent: content(run.baselineContent),
    acceptedContent: run.acceptedContent === undefined ? undefined : content(run.acceptedContent),
    candidate: prose(run.candidate), draft: prose(run.draft), revision: prose(run.revision),
    auditedCandidate: prose(run.auditedCandidate),
    passages: run.passages?.map((passage) => ({ ...passage, markdown: prose(passage.markdown)! })),
    selection: run.selection ? { ...run.selection, content: content(run.selection.content) } : undefined,
    selectedRevision: prose(run.selectedRevision),
    context: { ...run.context, text: prose(run.context.text)! },
  } : undefined;

  data.atlas.maps = data.atlas.maps.map((map) => ({ ...map, id: mapId(map.id) }));
  data.atlas.activeMapId = mapId(data.atlas.activeMapId);
  data.atlas.layers = data.atlas.layers.map((layer) => ({ ...layer, mapId: mapId(layer.mapId) }));
  data.atlas.markers = data.atlas.markers.map((marker) => ({ ...marker, mapId: mapId(marker.mapId) }));
  data.atlas.connections = data.atlas.connections.map((connection) => ({ ...connection, mapId: mapId(connection.mapId) }));
  data.atlas.images = data.atlas.images.map((image) => ({ ...image, mapId: mapId(image.mapId) }));
  if (data.atlas.generatedMaps) {
    data.atlas.generatedMaps = Object.fromEntries(
      Object.entries(data.atlas.generatedMaps).map(([id, value]) => [mapId(id), value]),
    );
  }
  if (data.atlas.snapshots) {
    data.atlas.snapshots = data.atlas.snapshots.map((snapshot) => ({
      ...snapshot,
      mapId: mapId(snapshot.mapId),
    }));
  }
  if (data.atlas.activeSnapshotByMap) {
    data.atlas.activeSnapshotByMap = Object.fromEntries(
      Object.entries(data.atlas.activeSnapshotByMap).map(([id, value]) => [mapId(id), value]),
    );
  }
  data.timeline.items = data.timeline.items.map((item) =>
    item.mapId ? { ...item, mapId: mapId(item.mapId) } : item,
  );

  data.assetLibrary.items = data.assetLibrary.items.map((asset) => ({ ...asset, id: assetId(asset.id) }));
  data.assetLibrary.files = data.assetLibrary.files.map((file) => ({ ...file, assetId: assetId(file.assetId) }));
  data.entries = data.entries.map((entry) => ({
    ...entry,
    content: content(entry.content),
    media: entry.media ? {
      ...entry.media,
      holographicCard: remapCardAssets(entry.media.holographicCard, assetId),
      primaryAssetId: entry.media.primaryAssetId ? assetId(entry.media.primaryAssetId) : undefined,
      bannerAssetId: entry.media.bannerAssetId ? assetId(entry.media.bannerAssetId) : undefined,
      galleryAssetIds: entry.media.galleryAssetIds?.map(assetId),
    } : undefined,
  }));
  data.revisions = data.revisions.map((revision) => ({ ...revision, content: content(revision.content) }));
  data.manuscripts.nodes = data.manuscripts.nodes.map((node) => ({
    ...node, content: content(node.content),
    creativeRun: creativeRun(node.creativeRun),
    selectionRun: creativeRun(node.selectionRun),
  }));
  return isolated;
}
