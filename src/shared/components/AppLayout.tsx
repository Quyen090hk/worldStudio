import { Component, lazy, Suspense, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { X } from "lucide-react";
import { Link, Outlet, useLocation } from "react-router-dom";

import { useEntryStore } from "../../features/entries/stores/useEntryStore";
import { useWorldStore } from "../../features/world/stores/useWorldStore";
import { useWorldRegistryStore } from "../../features/world/stores/useWorldRegistryStore";
import { useI18n } from "../i18n";
import { moduleForPath } from "../navigation/modules";
import { RouteErrorBoundary } from "./RouteErrorBoundary";
import { Topbar } from "./Topbar";
import { UndoToast } from "./UndoToast";
import { EntryDrawerHost } from "./EntryDrawerHost";
import { WorkspaceLoading } from "./WorkspaceLoading";
import { WorkspaceOnboardingTour } from "./WorkspaceOnboardingTour";
import {
  clearStorageWriteError,
  getStorageWriteError,
  subscribeStorageWriteError,
} from "../storage/storagePersistence";

const WorldSetupPage = lazy(() => import("../../features/world/WorldSetupPage").then((module) => ({ default: module.WorldSetupPage })));
const IdleFrontispiece = lazy(() => import("./IdleFrontispiece").then((module) => ({ default: module.IdleFrontispiece })));

// An optional idle screen must never interrupt the working document if its
// deferred download fails, for example after the user goes offline.
class OptionalIdleScreen extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  /** 捕获懒加载空闲屏异常并标记失败状态，避免影响主工作区渲染。 */
  static getDerivedStateFromError() { return { failed: true }; }
  /** 若空闲屏加载失败则降级为空，否则正常渲染子内容。 */
  render() { return this.state.failed ? null : this.props.children; }
}

/** 应用主布局组件：负责全局顶栏、路由出口、条目抽屉、撤销提示及空闲扉页的整体编排。 */
export function AppLayout() {
  const { t } = useI18n();
  const location = useLocation();
  const worldName = useWorldStore((state) => state.profile.name);
  const hasWorld = useWorldRegistryStore((state) =>
    state.worlds.some((world) => world.id === state.activeWorldId),
  );
  const drawerOpen = useEntryStore((state) => state.drawerOpen);
  const storageWriteError = useSyncExternalStore(
    subscribeStorageWriteError,
    getStorageWriteError,
    () => null,
  );
  const initialRoute = useRef(true);
  const currentModule = moduleForPath(location.pathname);

  useEffect(() => {
    document.title = worldName && hasWorld ? `${worldName} · World Studio` : "World Studio";
  }, [hasWorld, worldName]);

  useEffect(() => {
    if (initialRoute.current) {
      initialRoute.current = false;
      return;
    }
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [location.pathname]);

  if (!hasWorld) return <RouteErrorBoundary><Suspense fallback={<WorkspaceLoading message={t("worldSetup.title")} />}><WorldSetupPage /></Suspense></RouteErrorBoundary>;

  return (
    <div className="min-h-screen text-[var(--text)]">
      <a
        data-entry-drawer-background
        href="#main-content"
        className="fixed left-4 top-3 z-[70] -translate-y-20 rounded-full bg-[var(--button-primary-bg)] px-4 py-2 text-sm font-semibold text-[var(--button-primary-text)] shadow-xl transition-transform focus:translate-y-0"
      >
        {t("navigation.skipToContent")}
      </a>

      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {t(currentModule.label)}
      </span>

      <div data-entry-drawer-background className="flex min-h-screen flex-col">
          <Topbar />

          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8 lg:py-6"
          >
            <div className="mx-auto w-full max-w-[94rem]">
              {storageWriteError ? (
                <div
                  role="alert"
                  className="ws-compact-surface mb-4 flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
                >
                  <p className="min-w-0 flex-1 text-red-500">
                    {t(storageWriteError.quotaExceeded ? "storage.quotaExceeded" : "storage.writeFailed")}
                  </p>
                  <div className="flex items-center gap-2">
                    <Link
                      to="/settings"
                      className="ws-button-secondary flex h-9 items-center rounded-full px-4 text-xs font-semibold"
                    >
                      {t("storage.openSettings")}
                    </Link>
                    <button
                      type="button"
                      onClick={clearStorageWriteError}
                      className="ws-icon-button"
                      aria-label={t("common.close")}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              ) : null}
              <RouteErrorBoundary>
                <Outlet />
              </RouteErrorBoundary>
            </div>
          </main>
      </div>

      <AnimatePresence>
        {drawerOpen ? <EntryDrawerHost key="entry-drawer" /> : null}
      </AnimatePresence>
      <UndoToast />
      <WorkspaceOnboardingTour />
      <OptionalIdleScreen><Suspense fallback={null}><IdleFrontispiece /></Suspense></OptionalIdleScreen>
    </div>
  );
}
