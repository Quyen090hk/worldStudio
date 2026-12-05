import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { AppLayout } from "../shared/components/AppLayout";
import { NotFoundPage } from "../shared/components/NotFoundPage";
import { useI18n } from "../shared/i18n";
import { WorkspaceLoading } from "../shared/components/WorkspaceLoading";
import { routeLoaders } from "./routeLoaders";
const ManuscriptPage = lazy(() => routeLoaders.manuscript().then((module) => ({ default: module.ManuscriptPage })));

const EntriesPage = lazy(() =>
  routeLoaders.entries().then((module) => ({
    default: module.EntriesPage,
  })),
);
const EntryDetailPage = lazy(() =>
  routeLoaders.entryDetail().then((module) => ({
    default: module.EntryDetailPage,
  })),
);
const MapPage = lazy(() =>
  routeLoaders.map().then((module) => ({
    default: module.MapPage,
  })),
);
const SettingsPage = lazy(() =>
  routeLoaders.settings().then((module) => ({
    default: module.SettingsPage,
  })),
);
const AssetsPage = lazy(() =>
  routeLoaders.assets().then((module) => ({
    default: module.AssetsPage,
  })),
);
const CanvasPage = lazy(() =>
  routeLoaders.canvas().then((module) => ({
    default: module.CanvasPage,
  })),
);
const GraphPage = lazy(() =>
  routeLoaders.graph().then((module) => ({
    default: module.GraphPage,
  })),
);
const InspirationPage = lazy(() =>
  routeLoaders.inspiration().then((module) => ({
    default: module.InspirationPage,
  })),
);

/** 路由级异步加载包装组件，在懒加载页面就绪前展示统一的加载占位提示。 */
function RouteSuspense({
  children,
  message,
}: {
  children: ReactNode;
  message: string;
}) {
  return (
    <Suspense
      fallback={<WorkspaceLoading message={message} />}
    >
      {children}
    </Suspense>
  );
}
const TimelinePage = lazy(() =>
  routeLoaders.timeline().then((module) => ({
    default: module.TimelinePage,
  })),
);

/** 定义工作区全部懒加载路由与默认重定向规则。 */
export function AppRoutes() {
  const { t } = useI18n();
  return (
    <Routes>
      <Route path="/" element={<AppLayout />}>
        <Route index element={<Navigate to="/manuscript" replace />} />

        <Route
          path="manuscript"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <ManuscriptPage />
            </RouteSuspense>
          }
        />
        <Route path="dashboard" element={<Navigate to="/manuscript" replace />} />
        <Route
          path="entries"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <EntriesPage />
            </RouteSuspense>
          }
        />
        <Route
          path="entries/:entryId"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <EntryDetailPage />
            </RouteSuspense>
          }
        />

        <Route
          path="map"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <MapPage />
            </RouteSuspense>
          }
        />
        <Route
          path="graph"
          element={
            <RouteSuspense message={t("common.preparingGraph")}>
              <GraphPage />
            </RouteSuspense>
          }
        />
        <Route
          path="timeline"
          element={
            <RouteSuspense message={t("common.preparingChronology")}>
              <TimelinePage />
            </RouteSuspense>
          }
        />
        <Route
          path="canvas"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <CanvasPage />
            </RouteSuspense>
          }
        />
        <Route
          path="assets"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <AssetsPage />
            </RouteSuspense>
          }
        />
        <Route
          path="inspiration"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <InspirationPage />
            </RouteSuspense>
          }
        />
        <Route
          path="settings"
          element={
            <RouteSuspense message={t("common.preparingPage")}>
              <SettingsPage />
            </RouteSuspense>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
