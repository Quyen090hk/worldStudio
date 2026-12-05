import {
  MAP_IMAGE_STORE,
} from "../../../shared/storage/assetDatabase";
import { deleteRecord, readRecord, writeRecord } from "../../../shared/storage/database";

/** 从 IndexedDB 读取指定地图的底图 Blob 数据。 */
export async function loadMapImage(mapId: string) {
  return (await readRecord<Blob>(MAP_IMAGE_STORE, mapId)) ?? null;
}

/** 将地图底图 Blob 数据持久化保存到 IndexedDB。 */
export async function saveMapImage(mapId: string, image: Blob) {
  return writeRecord(MAP_IMAGE_STORE, mapId, image);
}

/** 从 IndexedDB 移除指定地图的底图数据。 */
export async function removeMapImage(mapId: string) {
  return deleteRecord(MAP_IMAGE_STORE, mapId);
}
