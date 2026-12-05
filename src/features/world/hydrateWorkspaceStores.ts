import { useAssetStore } from "../assets/stores/useAssetStore";
import { useCanvasStore } from "../canvas/stores/useCanvasStore";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useGraphSettingsStore } from "../graph/stores/useGraphSettingsStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { useMapStore } from "../map/stores/useMapStore";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { useWorldRegistryStore } from "./stores/useWorldRegistryStore";
import { useWorldStore } from "./stores/useWorldStore";
import { waitForEntryStateWrites } from "../entries/stores/normalizedEntryStateStorage";
import { waitForManuscriptStateWrites } from "../manuscript/stores/normalizedManuscriptStateStorage";
import { waitForIndexedDbStateWrites } from "../../shared/storage/database";

const stores = [
  useWorldRegistryStore,
  useWorldStore,
  useEntryStore,
  useRelationshipStore,
  useTimelineStore,
  useManuscriptStore,
  useMapStore,
  useCanvasStore,
  useAssetStore,
  useGraphSettingsStore,
];

let hydrationPromise: Promise<void> | null = null;

/** 确保所有异步持久化 Store 在工作区操作前完成水合加载。 */
export function hydrateWorkspaceStores() {
  if (!hydrationPromise) {
    hydrationPromise = Promise.all(
      stores.map((store) =>
        store.persist.hasHydrated() ? Promise.resolve() : store.persist.rehydrate(),
      ),
    ).then(() => undefined);
  }
  return hydrationPromise;
}

/** 在暴露新活跃世界 ID 前等待工作区恢复启动的所有写入操作完成。 */
export async function flushWorkspacePersistence() {
  await Promise.all([waitForEntryStateWrites(), waitForManuscriptStateWrites()]);
  await waitForIndexedDbStateWrites();
}
