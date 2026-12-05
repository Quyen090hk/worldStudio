// 可选扩展字体（IBM Plex Sans / Cormorant Garamond / Noto Serif SC，均采用 SIL OFL 1.1 免费商用开源许可），已裁剪未使用的展示字体 500 字重。
const fontStylesheetUrl = "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600;700&family=Noto+Serif+SC:wght@600;700&display=swap";

/** 非阻塞加载可选云端字体样式表，超时（1.5s）或离线时自动回退系统字体。 */
export async function loadOptionalFonts() {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 1_500);
  try {
    const response = await fetch(fontStylesheetUrl, { signal: controller.signal, credentials: "omit" });
    if (!response.ok) return;
    const css = await response.text();
    const style = document.createElement("style");
    style.dataset.workspaceFonts = "optional";
    style.textContent = css;
    document.head.append(style);
  } catch {
    // Existing system-font fallbacks remain usable offline or on a slow connection.
  } finally {
    window.clearTimeout(timeout);
  }
}
