import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Sparkles, X } from "lucide-react";
import { useI18n } from "../../../shared/i18n";
import { passageLabels } from "../passageLabels";
import type { ManuscriptTextSelection } from "../manuscriptTextSelection";
import type { CreativeScope } from "../creativeRun";

type Props = { scope: CreativeScope; selection: ManuscriptTextSelection | null; title: string; onClose: () => void; children: ReactNode };

/** 渲染手稿写作助手浮动弹层，支持自适应顶部定位与 Escape 快捷关闭。 */
export function ManuscriptWritingPopover({ scope, selection, title, onClose, children }: Props) {
  const { locale } = useI18n();
  const labels = passageLabels[locale];
  const heading = scope === "selection" ? labels.popup : labels.chapterTitle;
  const frame = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(80);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    /** 根据顶栏位置计算弹层顶部偏移与最大可视高度。 */
    function place() {
      const nextTop = Math.max(12, (document.querySelector(".ws-topbar")?.getBoundingClientRect().bottom ?? 0) + 8);
      element!.style.maxHeight = `${Math.max(0, window.innerHeight - nextTop - 12)}px`;
      setTop(nextTop);
    }
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    place();
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, []);
  useEffect(() => {
    /** 监听 Escape 键以关闭当前写作助手弹层。 */
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && (frame.current?.contains(event.target as Node) || selection?.editor.view.dom.contains(event.target as Node) || event.target === document.body)) { event.preventDefault(); event.stopPropagation(); onClose(); }
    }
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [onClose, selection]);
  return createPortal(<div ref={frame} role="dialog" aria-label={heading} className="ws-overlay-surface ws-popover-enter" style={{ position: "fixed", zIndex: 40, right: 12, top, width: "min(26rem, calc(100vw - 24px))", maxHeight: "calc(100dvh - 96px)", overflowY: "auto", overscrollBehavior: "contain", borderRadius: "1rem", fontSize: ".75rem", lineHeight: 1.65 }}>
    <header className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3" style={{ position: "sticky", top: 0, zIndex: 2, background: "var(--surface-solid)" }}>
      <div className="flex min-w-0 items-center gap-2"><Sparkles size={15} className="text-[var(--accent-strong)]" /><div className="min-w-0"><h2 className="text-sm font-semibold">{heading}</h2><p className="truncate text-xs text-[var(--text-faint)]">{title}</p></div></div>
      <button type="button" aria-label={labels.close} onClick={onClose} className="ws-button-secondary rounded-full p-2"><X size={15} /></button>
    </header>
    {children}
  </div>, document.body);
}
