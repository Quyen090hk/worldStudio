import {
  ASSET_FILE_STORE,
} from "../../shared/storage/assetDatabase";
import { deleteRecord, readRecord, STORE_ASSET_THUMBNAILS, writeRecord } from "../../shared/storage/database";

/** 从持久化存储中读取指定资源的原始文件 Blob。 */
export async function loadAssetFile(assetId: string) {
  return (await readRecord<Blob>(ASSET_FILE_STORE, assetId)) ?? null;
}

/** 将资源原始文件 Blob 写入持久化存储。 */
export async function saveAssetFile(assetId: string, file: Blob) {
  return writeRecord(ASSET_FILE_STORE, assetId, file);
}

/** 从持久化存储中同时删除资源原始文件与缩略图。 */
export async function removeAssetFile(assetId: string) {
  await Promise.all([
    deleteRecord(ASSET_FILE_STORE, assetId),
    deleteRecord(STORE_ASSET_THUMBNAILS, assetId),
  ]);
}

/** 从持久化存储中读取指定资源的缩略图 Blob。 */
export function loadAssetThumbnail(assetId: string) {
  return readRecord<Blob>(STORE_ASSET_THUMBNAILS, assetId);
}

/** 将资源缩略图 Blob 写入持久化存储。 */
export function saveAssetThumbnail(assetId: string, thumbnail: Blob) {
  return writeRecord(STORE_ASSET_THUMBNAILS, assetId, thumbnail);
}
