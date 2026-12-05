import { getAssetKind, MAX_ASSET_BYTES } from "../assetModel";
import { loadAssetFile, loadAssetThumbnail, removeAssetFile, saveAssetFile, saveAssetThumbnail } from "../assetStorage";
import { useAssetStore } from "../stores/useAssetStore";
import type { AssetRecord } from "../types";
import { useEntryStore } from "../../entries/stores/useEntryStore";
import { useWorldRegistryStore } from "../../world/stores/useWorldRegistryStore";
import { isAssetReferencedByStoredWorld } from "../../world/worldResourceReferences";
import { removeCardAsset } from "../../entries/holographicCard";
import { useManuscriptStore } from "../../manuscript/stores/useManuscriptStore";
import { isWorldWorkspaceTransitioning } from "../../world/workspaceActivity";
import { waitForEntryStateWrites } from "../../entries/stores/normalizedEntryStateStorage";
import { waitForManuscriptStateWrites } from "../../manuscript/stores/normalizedManuscriptStateStorage";
import { waitForIndexedDbStateWrites } from "../../../shared/storage/database";
import { countManuscriptWords } from "../../manuscript/manuscriptWordCount";
import { removeEmbeddedAsset } from "../assetReferences";

export { removeEmbeddedAsset } from "../assetReferences";

/** 校验当前操作未取消、世界工作区未切换且目标世界仍为激活状态。 */
function assertActiveWorld(worldId: string, signal?: AbortSignal) {
  if (signal?.aborted || isWorldWorkspaceTransitioning() || worldId !== useWorldRegistryStore.getState().activeWorldId) {
    throw new DOMException("Asset operation cancelled", "AbortError");
  }
}

/** 生成唯一的资源记录 ID。 */
function createAssetId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? `asset-${crypto.randomUUID()}`
    : `asset-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** 为图片文件生成缩放后的 WebP 格式缩略图 Blob。 */
async function createImageThumbnail(file: File) {
  if (!file.type.startsWith("image/")) return null;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
}

/** 校验并导入资源文件，计算哈希去重、生成缩略图并写入 IndexedDB 与状态仓库。 */
export async function addAssetFile(file: File, signal?: AbortSignal) {
  const worldId = useWorldRegistryStore.getState().activeWorldId;
  assertActiveWorld(worldId, signal);
  if (file.size > MAX_ASSET_BYTES) {
    throw new Error("asset-too-large");
  }

  const fingerprint = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  assertActiveWorld(worldId, signal);
  const duplicate = useAssetStore
    .getState()
    .assets.find((asset) => asset.fingerprint === fingerprint);
  if (duplicate) throw new Error(`asset-duplicate:${duplicate.name}`);

  const now = new Date().toISOString();
  const asset: AssetRecord = {
    id: createAssetId(),
    name: file.name,
    mediaType: file.type || "application/octet-stream",
    kind: getAssetKind(file.type),
    size: file.size,
    fingerprint,
    tags: [],
    createdAt: now,
    updatedAt: now,
  };

  let published = false;
  try {
    await saveAssetFile(asset.id, file);
    assertActiveWorld(worldId, signal);
    // Thumbnail decoding is optional; cancellation and storage failures are not.
    const thumbnail = await createImageThumbnail(file).catch(() => null);
    assertActiveWorld(worldId, signal);
    if (thumbnail) await saveAssetThumbnail(asset.id, thumbnail);
    assertActiveWorld(worldId, signal);
    useAssetStore.getState().addAsset(asset);
    published = true;
    await waitForIndexedDbStateWrites();
    return asset;
  } catch (error) {
    // A committed asset may already have been saved with its origin world.
    if (worldId === useWorldRegistryStore.getState().activeWorldId && !isWorldWorkspaceTransitioning()) {
      if (published) {
        useAssetStore.getState().deleteAsset(asset.id);
        await waitForIndexedDbStateWrites().catch(() => undefined);
      }
      await removeAssetFile(asset.id);
    } else if (!published) {
      await removeAssetFile(asset.id);
    }
    throw error;
  }
}

/** 删除指定资源文件，同步清理词条与文稿中的引用并支持失败回滚。 */
export async function deleteAssetFile(assetId: string) {
  const activeWorldId = useWorldRegistryStore.getState().activeWorldId;
  assertActiveWorld(activeWorldId);
  const sharedWithAnotherWorld = await isAssetReferencedByStoredWorld(assetId, activeWorldId);
  assertActiveWorld(activeWorldId);
  const [originalFile, originalThumbnail] = sharedWithAnotherWorld ? [null, null] : await Promise.all([loadAssetFile(assetId), loadAssetThumbnail(assetId)]);
  assertActiveWorld(activeWorldId);
  let previousEntries: ReturnType<typeof useEntryStore.getState>["entries"] = [];
  let previousNodes: ReturnType<typeof useManuscriptStore.getState>["nodes"] = [];
  let previousAsset: AssetRecord | undefined;
  let nextEntries = previousEntries;
  let nextNodes = previousNodes;
  let removedFile = false;
  let published = false;
  try {
    if (!sharedWithAnotherWorld) {
      removedFile = true;
      await removeAssetFile(assetId);
      assertActiveWorld(activeWorldId);
    }
    // Read immediately before the synchronous commit. Awaited binary I/O must
    // not let an earlier snapshot overwrite edits made while deletion runs.
    previousEntries = useEntryStore.getState().entries;
    previousNodes = useManuscriptStore.getState().nodes;
    previousAsset = useAssetStore.getState().assets.find((asset) => asset.id === assetId);
    const now = new Date().toISOString();
    nextEntries = previousEntries.map((entry) => {
      const media = entry.media;
      const content = removeEmbeddedAsset(entry.content, assetId);
      if (!media) return content === entry.content ? entry : { ...entry, content, updatedAt: now };
      const mediaChanged = media.primaryAssetId === assetId || media.bannerAssetId === assetId || media.galleryAssetIds?.includes(assetId) || Object.values(media.holographicCard?.layers ?? {}).includes(assetId);
      if (!mediaChanged && content === entry.content) return entry;
      const nextMedia = {
        ...media,
        holographicCard: removeCardAsset(media.holographicCard, assetId),
        primaryAssetId: media.primaryAssetId === assetId ? undefined : media.primaryAssetId,
        bannerAssetId: media.bannerAssetId === assetId ? undefined : media.bannerAssetId,
        galleryAssetIds: media.galleryAssetIds?.filter((id) => id !== assetId),
      };
      return { ...entry, content, media: nextMedia, updatedAt: now };
    });
    nextNodes = previousNodes.map((node) => {
      const content = removeEmbeddedAsset(node.content, assetId);
      return content === node.content ? node : { ...node, content, wordCount: countManuscriptWords(content), updatedAt: now };
    });
    useEntryStore.setState({ entries: nextEntries });
    useManuscriptStore.setState({ nodes: nextNodes });
    useAssetStore.getState().deleteAsset(assetId);
    published = true;
    await Promise.all([waitForEntryStateWrites(), waitForManuscriptStateWrites()]);
    await waitForIndexedDbStateWrites();
  } catch (error) {
    if (removedFile) {
      if (originalFile) await saveAssetFile(assetId, originalFile);
      if (originalThumbnail) await saveAssetThumbnail(assetId, originalThumbnail);
    }
    if (published && activeWorldId === useWorldRegistryStore.getState().activeWorldId && !isWorldWorkspaceTransitioning()) {
      // Revert only records still owned by this operation, preserving later edits.
      useEntryStore.setState((state) => ({ entries: state.entries.map((entry) => {
        const index = nextEntries.indexOf(entry);
        return index < 0 ? entry : previousEntries[index];
      }) }));
      useManuscriptStore.setState((state) => ({ nodes: state.nodes.map((node) => {
        const index = nextNodes.indexOf(node);
        return index < 0 ? node : previousNodes[index];
      }) }));
      if (previousAsset && !useAssetStore.getState().assets.some((asset) => asset.id === assetId)) useAssetStore.getState().addAsset(previousAsset);
      await Promise.allSettled([waitForEntryStateWrites(), waitForManuscriptStateWrites(), waitForIndexedDbStateWrites()]);
    }
    throw error;
  }
}
