import { AlertTriangle, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "../i18n";
import { SoftDialogContext, type DialogOptions } from "./softDialogContext";
import { isTopmostModal, lockBodyScroll, trapModalFocus } from "./modalFocus";

type DialogRequest = DialogOptions & {
  kind: "confirm" | "prompt";
  resolve: (value: boolean | string | null) => void;
};

/** 提供应用级确认弹窗（confirm）与输入弹窗（prompt）能力的 Context Provider。 */
export function SoftDialogProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [request, setRequest] = useState<DialogRequest | null>(null);
  const [value, setValue] = useState("");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const promptRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const close = useCallback((result: boolean | string | null) => {
    setRequest((current) => {
      current?.resolve(result);
      return null;
    });
    window.requestAnimationFrame(() => previousFocusRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!request) return;
    const unlockScroll = lockBodyScroll();
    const frame = requestAnimationFrame(() => request.kind === "prompt" ? promptRef.current?.focus() : request.danger ? cancelRef.current?.focus() : confirmRef.current?.focus());
    /** 处理当前最顶层对话框的 Escape 取消与 Tab 焦点循环。 */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isTopmostModal(dialogRef.current)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close(request.kind === "confirm" ? false : null);
        return;
      }
      trapModalFocus(event, dialogRef.current);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      unlockScroll();
    };
  }, [close, request]);

  const confirm = useCallback((options: DialogOptions) => new Promise<boolean>((resolve) => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setValue(options.defaultValue ?? "");
    setRequest({ ...options, kind: "confirm", resolve: (result) => resolve(result === true) });
  }), []);
  const prompt = useCallback((options: DialogOptions) => new Promise<string | null>((resolve) => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setValue(options.defaultValue ?? "");
    setRequest({ ...options, kind: "prompt", resolve: (result) => resolve(typeof result === "string" ? result : null) });
  }), []);

  return <SoftDialogContext.Provider value={{ confirm, prompt }}>
    {children}
    {request ? createPortal(
      <div className="ws-backdrop-enter fixed inset-0 z-[200] flex items-center justify-center bg-[color-mix(in_srgb,var(--text)_24%,transparent)] p-4 backdrop-blur-[3px]" onMouseDown={(event) => { if (event.target === event.currentTarget) close(request.kind === "confirm" ? false : null); }}>
        <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="soft-dialog-title" aria-describedby="soft-dialog-description" className="ws-dialog-surface ws-popover-enter w-full max-w-md p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${request.danger ? "bg-red-500/10 text-[var(--danger)]" : "bg-[var(--accent-soft)] text-[var(--accent)]"}`}>
              {request.danger ? <AlertTriangle size={18} /> : <MessageCircle size={18} />}
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="soft-dialog-title" className="ws-display text-xl font-semibold text-[var(--text)]">{request.title ?? t(request.danger ? "dialog.caution" : "dialog.confirmTitle")}</h2>
              <p id="soft-dialog-description" className="mt-2 text-sm leading-6 text-[var(--text-muted)]">{request.message}</p>
              {request.kind === "prompt" ? <input ref={promptRef} aria-label={request.message} value={value} onChange={(event) => setValue(event.target.value)} placeholder={request.placeholder} onKeyDown={(event) => { if (event.key === "Enter" && (request.allowEmpty || value.trim())) close(value.trim()); }} className="ws-input ws-field mt-4 w-full text-sm" /> : null}
            </div>
          </div>
          <div className="mt-6 flex justify-end gap-2">
            <button ref={cancelRef} type="button" onClick={() => close(request.kind === "confirm" ? false : null)} className="ws-button-secondary h-10 rounded-full px-4 text-sm font-semibold">{t("common.cancel")}</button>
            <button ref={confirmRef} type="button" disabled={request.kind === "prompt" && !request.allowEmpty && !value.trim()} onClick={() => close(request.kind === "prompt" ? value.trim() : true)} className={`h-10 rounded-full px-5 text-sm font-semibold transition disabled:opacity-40 ${request.danger ? "bg-[var(--danger-solid)] text-white hover:brightness-110" : "ws-button-primary"}`}>{request.confirmLabel ?? t("common.confirm")}</button>
          </div>
        </section>
      </div>, document.body) : null}
  </SoftDialogContext.Provider>;
}
