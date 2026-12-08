import React from "react";
import ReactDOM from "react-dom/client";
import { flushSync } from "react-dom";
import { BrowserRouter } from "react-router-dom";

import App from "./app/App";
import { getInitialLocale, I18nProvider, preloadLocale } from "./shared/i18n";
import { ThemeProvider } from "./shared/theme/ThemeProvider";
import { SoftDialogProvider } from "./shared/components/SoftDialogProvider";
import { clearLegacyBusinessStorage } from "./shared/storage/database";
import { requestPersistentStorage } from "./shared/storage/storagePersistence";
import { hydrateWorkspaceStores } from "./features/world/hydrateWorkspaceStores";
import {
  revealApplication,
  showOpeningError,
  waitForFonts,
} from "./shared/opening/openingScreen";
import "./index.css";
import { loadOptionalFonts } from "./shared/opening/optionalFonts";

clearLegacyBusinessStorage();

/** 检测当前是否运行在 Tauri 桌面容器内。 */
function isTauriRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** 在生产构建且浏览器支持时静默注册离线 Service Worker 外壳（桌面端跳过）。 */
function registerOfflineShell() {
  if (
    isTauriRuntime() ||
    !import.meta.env.PROD ||
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator)
  ) {
    return;
  }
  try {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  } catch {
    // 受限浏览器或隐私模式下忽略离线缓存注册失败，确保主工作区不受影响。
  }
}

/** 应用启动入口：并行完成状态水合、字体与语言包预加载，渲染根组件并揭幕工作区。 */
async function bootstrap() {
  try {
    const readiness = Promise.all([
      hydrateWorkspaceStores(),
      waitForFonts(),
      preloadLocale(getInitialLocale()),
    ]);
    await readiness;
    // Local-directory backup support is not required to paint the workspace.
    // Load it after hydration so backup serializers do not inflate the first route.
    void import("./features/settings/localWorkspaceAutoSync").then(({ startLocalWorkspaceAutoSync }) => startLocalWorkspaceAutoSync());

    const rootElement = document.getElementById("root")!;
    const root = ReactDOM.createRoot(rootElement);
    const application = (
      <React.StrictMode>
        <ThemeProvider>
          <I18nProvider>
            <SoftDialogProvider>
              <BrowserRouter>
                <App />
              </BrowserRouter>
            </SoftDialogProvider>
          </I18nProvider>
        </ThemeProvider>
      </React.StrictMode>
    );
    /** 同步刷新挂载根应用，确保首帧在撤除启动遮罩前完成渲染。 */
    const renderApplication = () => flushSync(() => root.render(application));
    renderApplication();
    revealApplication();
    void requestPersistentStorage();
    void loadOptionalFonts();
    registerOfflineShell();
  } catch (error) {
    showOpeningError(error);
  }
}

void bootstrap();
