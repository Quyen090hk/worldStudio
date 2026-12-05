/** 挂载全局装饰性点击反馈层与事件监听（不影响控件原生点击、聚焦与表单行为），并返回卸载清理函数。 */
export function installClickFeedback() {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const layer = document.createElement("div");
  layer.className = "ws-click-feedback-layer";
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);
  const running = new Map<HTMLElement, { source: HTMLElement; animations: Animation[] }>();
  let frame = 0;

  /** 取消并移除指定反馈节点及其关联动画。 */
  function remove(node: HTMLElement) {
    running.get(node)?.animations.forEach((animation) => animation.cancel());
    running.delete(node);
    node.remove();
  }
  /** 清空所有运行中的反馈节点并取消源节点存活检查帧。 */
  function clear() {
    for (const node of running.keys()) remove(node);
    cancelAnimationFrame(frame); frame = 0;
  }
  /** 逐帧检测源控件是否仍在 DOM 中，若已卸载则立即清理对应反馈节点。 */
  function checkSources() {
    for (const [node, item] of running) if (!item.source.isConnected) remove(node);
    frame = running.size ? requestAnimationFrame(checkSources) : 0;
  }
  /** 注册并限制并发反馈节点数量（最多 6 个），在动画结束后自动清理节点。 */
  function track(node: HTMLElement, source: HTMLElement, animations: Animation[]) {
    // Rapid clicking should never accumulate an unbounded set of DOM nodes or animations.
    if (running.size >= 6) remove(running.keys().next().value!);
    running.set(node, { source, animations });
    if (!frame) frame = requestAnimationFrame(checkSources);
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => remove(node));
  }
  /** 在指针按下或回车/空格键触发时清理目标控件上未完成的旧反馈动画。 */
  function resetPress(event: Event) {
    if (event instanceof KeyboardEvent && (event.repeat || (event.key !== "Enter" && event.key !== " "))) return;
    if (!(event.target instanceof Element)) return;
    const source = event.target.closest('button, a[href], [role="button"]');
    for (const [node, item] of running) if (item.source === source) remove(node);
  }
  /** 使用统一缓动曲线对目标 DOM 元素执行 Web Animations API 关键帧动画。 */
  const animate = (node: HTMLElement, frames: Keyframe[], duration: number) => node.animate(frames, { duration, easing: "cubic-bezier(.2,.7,.2,1)", fill: "both" });

  /** 捕获可信主按钮点击事件，为符合条件的控件生成水波纹及图标微交互反馈动画。 */
  function feedback(event: MouseEvent) {
    if (!event.isTrusted || reducedMotion.matches || event.button !== 0 || !(event.target instanceof Element)) return;
    const control = event.target.closest<HTMLElement>('button, a[href], [role="button"]');
    if (!control || control.closest('[data-click-feedback="none"], [contenteditable="true"]') || control.matches(':disabled, [aria-disabled="true"], [hidden]')) return;
    const rect = control.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const styles = getComputedStyle(control);
    if (styles.visibility !== "visible") return;
    const container = document.createElement("div");
    container.className = "ws-click-feedback";
    Object.assign(container.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, borderRadius: styles.borderRadius, overflow: "hidden" });
    layer.append(container);
    const wave = document.createElement("span");
    const diameter = Math.hypot(rect.width, rect.height) * 2;
    const x = event.detail === 0 ? rect.width / 2 : Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const y = event.detail === 0 ? rect.height / 2 : Math.max(0, Math.min(rect.height, event.clientY - rect.top));
    Object.assign(wave.style, { position: "absolute", left: `${x - diameter / 2}px`, top: `${y - diameter / 2}px`, width: `${diameter}px`, height: `${diameter}px`, borderRadius: "50%", background: styles.color });
    container.append(wave);
    const animations = [
      animate(control, [{ scale: ".97" }, { scale: "1.006", offset: .65 }, { scale: "1" }], 220),
      animate(wave, [{ transform: "scale(.08)", opacity: 0.14 }, { transform: "scale(.7)", opacity: 0.07, offset: 0.55 }, { transform: "scale(1)", opacity: 0 }], 320),
    ];

    const icon = control.querySelector<HTMLElement>("[data-feedback-icon]");
    const kind = control.dataset.clickFeedback;
    if (icon && kind === "reaction" && control.getAttribute("aria-pressed") !== "true") {
      animations.push(animate(icon, [{ transform: "scale(.55)" }, { transform: "scale(1.28)", offset: 0.42 }, { transform: "scale(.94)", offset: 0.72 }, { transform: "scale(1)" }], 420));
      const bounds = icon.getBoundingClientRect();
      const color = styles.getPropertyValue(control.dataset.feedbackTone === "favorite" ? "--feedback-favorite" : "--accent").trim() || styles.color;
      const burst = document.createElement("div");
      burst.className = "ws-click-feedback ws-feedback-burst";
      Object.assign(burst.style, { left: `${bounds.left + bounds.width / 2}px`, top: `${bounds.top + bounds.height / 2}px` });
      layer.append(burst);
      const ring = document.createElement("span");
      Object.assign(ring.style, { position: "absolute", width: "32px", height: "32px", left: "-16px", top: "-16px", border: `2px solid ${color}`, borderRadius: "50%" });
      burst.append(ring);
      const burstAnimations = [animate(ring, [{ transform: "scale(.4)", opacity: .7 }, { transform: "scale(1.6)", opacity: 0 }], 360)];
      for (let i = 0; i < 8; i++) {
        const dot = document.createElement("span");
        const angle = i * Math.PI / 4;
        const distance = i % 2 ? 24 : 29;
        Object.assign(dot.style, { position: "absolute", width: "3px", height: "3px", left: "-1.5px", top: "-1.5px", borderRadius: "50%", background: color });
        burst.append(dot);
        burstAnimations.push(animate(dot, [{ transform: `translate(${Math.cos(angle) * 9}px, ${Math.sin(angle) * 9}px) scale(.5)`, opacity: 0 }, { opacity: .9, offset: .2 }, { transform: `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance}px) scale(.3)`, opacity: 0 }], 440));
      }
      track(burst, control, burstAnimations);
    } else if (icon && kind === "rotate") {
      animations.push(animate(icon, [{ transform: "rotate(0deg)" }, { transform: "rotate(180deg)" }], 320));
    }
    track(container, control, animations);
  }

  /** 当系统开启减少动态效果偏好时立即清除当前所有反馈动画。 */
  const motionChanged = () => { if (reducedMotion.matches) clear(); };
  /** 当页面切入后台不可见状态时清理残留的点击反馈动画。 */
  const visibilityChanged = () => { if (document.hidden) clear(); };
  document.addEventListener("click", feedback, true);
  document.addEventListener("pointerdown", resetPress, true);
  document.addEventListener("keydown", resetPress, true);
  document.addEventListener("scroll", clear, true);
  document.addEventListener("visibilitychange", visibilityChanged);
  reducedMotion.addEventListener("change", motionChanged);
  return () => {
    document.removeEventListener("click", feedback, true);
    document.removeEventListener("pointerdown", resetPress, true);
    document.removeEventListener("keydown", resetPress, true);
    document.removeEventListener("scroll", clear, true);
    document.removeEventListener("visibilitychange", visibilityChanged);
    reducedMotion.removeEventListener("change", motionChanged);
    clear(); layer.remove();
  };
}
