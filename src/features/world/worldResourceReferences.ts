import { useWorldRegistryStore } from "./stores/useWorldRegistryStore";
import { loadWorldWorkspace } from "./workspaceStorage";

/** 收集除指定世界外所有已存储工作区引用的地图与素材 ID 集合。 */
export async function getStoredWorldResourceIds(excludedWorldId?: string) {
  const mapIds = new Set<string>();
  const assetIds = new Set<string>();
  for (const world of useWorldRegistryStore.getState().worlds) {
    if (world.id === excludedWorldId) continue;
    const workspace = await loadWorldWorkspace(world.id);
    if (!workspace) continue;
    workspace.data.atlas.maps.forEach((map) => mapIds.add(map.id));
    workspace.data.assetLibrary.items.forEach((asset) => assetIds.add(asset.id));
  }
  return { mapIds, assetIds };
}

/** 检查是否存在除指定世界外满足给定断言的已存储世界工作区。 */
async function someStoredWorld(
  predicate: (workspace: NonNullable<Awaited<ReturnType<typeof loadWorldWorkspace>>>) => boolean,
  excludedWorldId?: string,
) {
  const worlds = useWorldRegistryStore.getState().worlds;
  for (const world of worlds) {
    if (world.id === excludedWorldId) continue;
    const workspace = await loadWorldWorkspace(world.id);
    if (workspace && predicate(workspace)) return true;
  }
  return false;
}

/** 判断指定素材 ID 是否仍被其他已存储世界工作区引用。 */
export function isAssetReferencedByStoredWorld(assetId: string, excludedWorldId?: string) {
  return someStoredWorld(
    (workspace) => workspace.data.assetLibrary.items.some((asset) => asset.id === assetId),
    excludedWorldId,
  );
}

/** 判断指定地图 ID 的底图是否仍被其他已存储世界工作区引用。 */
export function isMapImageReferencedByStoredWorld(mapId: string, excludedWorldId?: string) {
  return someStoredWorld(
    (workspace) => workspace.data.atlas.maps.some((map) => map.id === mapId),
    excludedWorldId,
  );
}
