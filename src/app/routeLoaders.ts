// The routes and intent preload share the browser's module cache. Heavy tools
// stay lazy; simply viewing the navigation never downloads every editor.
export const routeLoaders = {
  manuscript: () => import("../features/manuscript/ManuscriptPage"),
  entries: () => import("../features/entries/EntriesPage"),
  entryDetail: () => import("../features/entries/EntryDetailPage"),
  map: () => import("../features/map/MapPage"),
  graph: () => import("../features/graph/GraphPage"),
  timeline: () => import("../features/timeline/TimelinePage"),
  canvas: () => import("../features/canvas/CanvasPage"),
  assets: () => import("../features/assets/AssetsPage"),
  inspiration: () => import("../features/inspiration/InspirationPage"),
  settings: () => import("../features/settings/SettingsPage"),
};

const pending = new Set<string>();

/** 根据路由路径按需预加载对应的工作区页面模块，避免重复触发同一路由的加载请求。 */
export function preloadWorkspaceRoute(path: string) {
  const key = path.split("/")[1] as keyof typeof routeLoaders;
  const loader = routeLoaders[key];
  if (!loader || pending.has(key)) return;
  pending.add(key);
  void loader().catch(() => pending.delete(key));
}
