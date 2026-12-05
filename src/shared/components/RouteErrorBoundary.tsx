import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

import { useI18n } from "../i18n";

type ErrorBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode;
};

class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  { hasError: boolean }
> {
  state = { hasError: false };

  /** 捕获子路由渲染错误并更新边界失败状态。 */
  static getDerivedStateFromError() {
    return { hasError: true };
  }

  /** 记录路由渲染失败时的异常与组件堆栈信息。 */
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Route rendering failed", error, info);
  }

  /** 在发生错误时展示降级界面，否则渲染受保护的子路由内容。 */
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

/** 路由级错误边界包装器，随路由路径切换自动重置并提供刷新或返回手稿页操作。 */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();

  const fallback = (
    <section
      role="alert"
      className="ws-surface mx-auto max-w-2xl rounded-[2rem] px-6 py-12 text-center sm:px-10"
    >
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-500/10 text-red-600 dark:text-red-300">
        <AlertTriangle size={24} />
      </span>
      <p className="ws-eyebrow mt-6">{t("error.eyebrow")}</p>
      <h2 className="ws-display mt-3 text-4xl font-semibold text-[var(--text)]">
        {t("error.title")}
      </h2>
      <p className="mx-auto mt-4 max-w-lg text-sm leading-7 text-[var(--text-muted)]">
        {t("error.description")}
      </p>
      <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="ws-button-primary flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold"
        >
          <RefreshCw size={16} />
          {t("error.reload")}
        </button>
        <button
          type="button"
          onClick={() => navigate("/manuscript")}
          className="ws-button-secondary flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold"
        >
          <Home size={16} />
          {t("error.dashboard")}
        </button>
      </div>
    </section>
  );

  return (
    <ErrorBoundary key={`${location.pathname}${location.search}`} fallback={fallback}>
      {children}
    </ErrorBoundary>
  );
}
