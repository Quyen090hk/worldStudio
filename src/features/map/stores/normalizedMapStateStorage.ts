import { STORE_MAP_GEOMETRY, STORE_MAP_SNAPSHOTS } from "../../../shared/storage/database";
import { createNormalizedPersistStorage } from "../../../shared/storage/normalizedPersistStorage";

const normalized = createNormalizedPersistStorage({
  collections: [
    // Snapshots carry base64 previews; generated geometry carries province rings.
    // Both are large and change rarely, so they live outside the main map record.
    { field: "snapshots", idsField: "_snapshotIds", store: STORE_MAP_SNAPSHOTS },
    { field: "generatedMaps", idsField: "_generatedMapIds", store: STORE_MAP_GEOMETRY, kind: "record" },
  ],
});

/**
 * 地图 store 的持久化存储：快照与生成几何按记录拆分存放，
 * 移动图钉或切换图层时只重写轻量的主状态，不再整包序列化预览图与多边形。
 */
export const mapPersistStorage = normalized.storage;

/** 字符串信封接口，供直接读写 JSON 状态的调用方与测试使用。 */
export const normalizedMapStateStorage = normalized.stringStorage;

/** 立即提交挂起的地图写入并等待其完成。 */
export function waitForMapStateWrites() {
  return normalized.waitForWrites();
}
