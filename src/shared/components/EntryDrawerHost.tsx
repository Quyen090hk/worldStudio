import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { RefreshCw, X } from "lucide-react";

import { useEntryStore } from "../../features/entries/stores/useEntryStore";
import { useI18n } from "../i18n";
import { isTopmostModal, lockBodyScroll, trapModalFocus } from "./modalFocus";

const EntryDrawer = lazy(() => import("../../features/entries/components/EntryDrawer").then((module) => ({ default: module.EntryDrawer })));

class DrawerErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  /** 捕获抽屉组件加载或渲染异常并切换至降级状态。 */
  static getDerivedStateFromError() { return { failed: true }; }
  /** 加载失败时渲染降级界面，否则渲染抽屉子内容。 */
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** 抽屉加载中或加载失败时的降级弹窗骨架与交互容器。 */
function DrawerFallback({ failed = false }: { failed?: boolean }) {
  const { t } = useI18n();
  const close = useEntryStore((state) => state.closeDrawer);
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    /** 处理抽屉降级弹窗内的 Escape 关闭与 Tab 焦点限制。 */
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isTopmostModal(ref.current)) return;
      if (event.key === "Escape") { event.preventDefault(); close(); }
      else trapModalFocus(event, ref.current);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [close]);
  return <>
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} className="fixed inset-0 z-[60] bg-[color-mix(in_srgb,var(--text)_24%,transparent)] backdrop-blur-[2px]" />
    <motion.aside ref={ref} role="dialog" aria-modal="true" aria-labelledby="drawer-loading-title" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.18 }} className="ws-dialog-surface fixed inset-2 z-[65] flex flex-col overflow-hidden sm:inset-y-4 sm:left-auto sm:right-4 sm:w-[min(40rem,calc(100vw-2rem))]">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--border)] p-5 sm:p-6">
        <h2 id="drawer-loading-title" className="text-lg font-semibold">{t(failed ? "error.title" : "entry.loading")}</h2>
        <button ref={closeRef} type="button" className="ws-icon-button" aria-label={t("entry.closeDrawer")} onClick={close}><X size={18} /></button>
      </header>
      {failed ? <div role="alert" className="p-6">
        <p className="text-sm leading-7 text-[var(--text-muted)]">{t("entry.loadError")}</p>
        <button type="button" onClick={() => window.location.reload()} className="ws-button-primary mt-6 flex h-10 items-center gap-2 px-4 text-sm"><RefreshCw size={16} />{t("error.reload")}</button>
      </div> : <div role="status" aria-label={t("entry.loading")} aria-busy="true" className="space-y-7 p-6">
        {[1, 2, 3, 4].map((row) => <div key={row} aria-hidden="true" className="space-y-3"><div className="ws-skeleton w-20" /><div className="ws-skeleton w-full" style={{ height: row === 4 ? "7rem" : "2.75rem" }} /></div>)}
      </div>}
    </motion.aside>
  </>;
}

// Keep modal ownership through loading and the final exit frame. The entry ID
// is captured so clearing the store's selection cannot flash a blank edit form.
/** 托管懒加载条目抽屉的宿主组件，负责锁定背景惰性状态、滚动锁定与焦点恢复。 */
export function EntryDrawerHost() {
  const [editingEntryId] = useState(() => useEntryStore.getState().editingEntryId);
  const [previousFocus] = useState(() => document.activeElement as HTMLElement | null);
  useLayoutEffect(() => {
    const background = Array.from(document.querySelectorAll<HTMLElement>("[data-entry-drawer-background]"));
    const priorInert = background.map((element) => element.inert);
    const unlock = lockBodyScroll();
    background.forEach((element) => { element.inert = true; });
    return () => {
      background.forEach((element, index) => { element.inert = priorInert[index]; });
      unlock();
      window.requestAnimationFrame(() => { if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); });
    };
  }, [previousFocus]);
  return <DrawerErrorBoundary fallback={<DrawerFallback failed />}>
    <Suspense fallback={<DrawerFallback />}><EntryDrawer editingEntryId={editingEntryId} /></Suspense>
  </DrawerErrorBoundary>;
}
