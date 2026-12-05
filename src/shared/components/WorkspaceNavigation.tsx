import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { Link, useLocation } from "react-router-dom";
import { preloadWorkspaceRoute } from "../../app/routeLoaders";
import { useI18n } from "../i18n";
import { moduleForPath, workspaceModules } from "../navigation/modules";

/** 桌面端顶栏下方的工作区主导航标签栏，支持悬停/聚焦预加载路由及共享布局指示条动画。 */
export function WorkspaceNavigation() {
  const { t } = useI18n();
  const location = useLocation();
  const current = moduleForPath(location.pathname);
  const reduceMotion = useReducedMotion();

  return (
    <LayoutGroup id="workspace-navigation">
      <nav className="ws-workspace-navigation" aria-label={t("navigation.primary")}>
        {workspaceModules.map((item) => {
          const active = current.path === item.path;
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              to={item.path}
              onPointerEnter={() => preloadWorkspaceRoute(item.path)}
              onFocus={() => preloadWorkspaceRoute(item.path)}
              className="ws-workspace-tab"
              aria-current={active ? "page" : undefined}
            >
              <Icon size={15} strokeWidth={1.65} />
              <span>{t(item.label)}</span>
              {active ? (
                <motion.span
                  className="ws-workspace-tab-marker"
                  layoutId="active-module"
                  transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }}
                  aria-hidden="true"
                />
              ) : null}
            </Link>
          );
        })}
      </nav>
    </LayoutGroup>
  );
}
