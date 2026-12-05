/** 等待浏览器字体加载就绪，最多等待 1.5 秒以避免阻塞启动画面。 */
export async function waitForFonts() {
  if (!("fonts" in document)) return;
  await Promise.race([
    document.fonts.ready.then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, 1_500)),
  ]);
}

/** 触发应用入场动画并在首帧绘制后渐隐移除启动加载外壳（`#workspace-boot`）。 */
export function revealApplication() {
  const loading = document.getElementById("workspace-boot");
  const root = document.getElementById("root");
  root?.classList.add("app-entering");
  // Let the first React frame paint before retiring the matching loading shell.
  requestAnimationFrame(() => {
    loading?.setAttribute("aria-busy", "false");
    loading?.classList.add("is-leaving");
  });
  window.setTimeout(() => {
    loading?.remove();
    root?.classList.remove("app-entering");
  }, 320);
}

/** 在启动失败时记录错误日志并将启动外壳标记为错误状态。 */
export function showOpeningError(error: unknown) {
  console.error("Application bootstrap failed", error);
  const loading = document.getElementById("workspace-boot");
  loading?.setAttribute("data-error", "true");
  loading?.setAttribute("aria-busy", "false");
}
