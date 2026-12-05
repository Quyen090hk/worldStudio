import { useAssetStore } from "../assets/stores/useAssetStore";
import { useCanvasStore } from "../canvas/stores/useCanvasStore";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useGraphSettingsStore } from "../graph/stores/useGraphSettingsStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { useMapStore } from "../map/stores/useMapStore";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import { useWorldStore } from "../world/stores/useWorldStore";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { isWorldWorkspaceTransitioning } from "../world/workspaceActivity";
import { activeLocalWorldId, getLocalDirectoryStatus, getLocalSyncMetadata, getLocalSyncSettings, LOCAL_SYNC_EVENT, markLocalWorkspaceChanged } from "./localWorkspaceConnection";
import { syncWorkspaceToLocalDirectory } from "./localWorkspaceDirectory";

let stopCurrent: (() => void) | null = null;

/** 订阅持久化内容变更（忽略抽屉、选中项和焦点变化），按配置自动同步到本地目录。 */
export function startLocalWorkspaceAutoSync() {
  if (stopCurrent || typeof window === "undefined") return stopCurrent ?? (() => undefined);
  let timer: number | null = null;
  let generation = 0;
  let stopped = false;
  const unsubscribers: (() => void)[] = [];

  /** 清除待执行的防抖自动同步定时器。 */
  const clear = () => { if (timer !== null) window.clearTimeout(timer); timer = null; };
  /** 根据当前同步设置、脏标记与目录状态调度或取消自动同步定时器。 */
  const refresh = async () => {
    const token = ++generation;
    clear();
    const worldId = activeLocalWorldId();
    if (!worldId || isWorldWorkspaceTransitioning()) return;
    const [settings, metadata, status] = await Promise.all([getLocalSyncSettings(worldId), getLocalSyncMetadata(worldId), getLocalDirectoryStatus(worldId)]);
    if (stopped || token !== generation || worldId !== activeLocalWorldId() || settings.mode !== "auto" || !metadata.dirty || metadata.syncing || metadata.blocked || metadata.lastError || status.state !== "ready") return;
    timer = window.setTimeout(() => {
      timer = null;
      if (worldId !== activeLocalWorldId() || isWorldWorkspaceTransitioning()) return;
      // A background operation never requests permission or resolves local edits implicitly.
      void syncWorkspaceToLocalDirectory({ requestPermission: false }).catch(() => undefined);
    }, settings.delaySeconds * 1000);
  };
  /** 安全触发刷新调度并吞掉未捕获的异步异常。 */
  const refreshSafely = () => { void refresh().catch(() => undefined); };
  /** 标记本地工作区已变更并重新安排自动同步。 */
  const changed = () => {
    markLocalWorkspaceChanged();
    refreshSafely();
  };
  /** 监听指定 Store 的切片变化并在字段引用改变时触发同步标记。 */
  const watch = <S,>(store: { subscribe(listener: (state: S, previous: S) => void): () => void }, select: (state: S) => unknown[]) => {
    unsubscribers.push(store.subscribe((state, previous) => {
      const before = select(previous);
      if (select(state).some((value, index) => value !== before[index])) changed();
    }));
  };
  watch(useWorldStore, (state) => [state.profile]);
  watch(useEntryStore, (state) => [state.entries, state.revisions]);
  watch(useRelationshipStore, (state) => [state.relationships]);
  watch(useTimelineStore, (state) => [state.items, state.eras, state.lanes, state.yearFormat]);
  watch(useManuscriptStore, (state) => [state.manuscripts, state.nodes]);
  watch(useMapStore, (state) => [state.maps, state.layers, state.markers, state.connections]);
  watch(useCanvasStore, (state) => [state.cards, state.connections]);
  watch(useAssetStore, (state) => [state.assets]);
  watch(useGraphSettingsStore, (state) => [state.visibleTypes, state.showSecrets, state.showOrphans, state.nodeRepulsion, state.linkDistance, state.linkElasticity, state.centerGravity, state.animationDuration, state.groups]);
  unsubscribers.push(useWorldRegistryStore.subscribe((state, previous) => {
    if (state.activeWorldId !== previous.activeWorldId) {
      // Flush changes made during hydration to the newly selected world's own connection.
      markLocalWorkspaceChanged(state.activeWorldId);
      refreshSafely();
      queueMicrotask(refreshSafely);
    }
  }));
  window.addEventListener(LOCAL_SYNC_EVENT, refreshSafely);
  window.addEventListener("focus", refreshSafely);
  refreshSafely();
  /** 停止自动同步订阅、清理定时器并移除全局事件监听。 */
  const stop = () => {
    stopped = true;
    generation += 1;
    clear();
    unsubscribers.forEach((unsubscribe) => unsubscribe());
    window.removeEventListener(LOCAL_SYNC_EVENT, refreshSafely);
    window.removeEventListener("focus", refreshSafely);
    stopCurrent = null;
  };
  stopCurrent = stop;
  return stop;
}
