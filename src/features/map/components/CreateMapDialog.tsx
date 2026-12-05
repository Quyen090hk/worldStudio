import { Map, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { isTopmostModal, lockBodyScroll, trapModalFocus } from "../../../shared/components/modalFocus";
import { useI18n } from "../../../shared/i18n";
import { MAP_SCALES } from "../mapOptions";
import type { MapScale } from "../types";

/** 地图新建与重命名弹窗组件，负责表单状态、焦点陷阱与快捷键关闭。 */
export function CreateMapDialog({
  mode = "create",
  initialName = "",
  initialScale = "Region",
  onSubmit,
  onClose,
}: {
  mode?: "create" | "edit";
  initialName?: string;
  initialScale?: MapScale;
  onSubmit: (name: string, scale: MapScale) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [scale, setScale] = useState<MapScale>(initialScale);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const unlock = lockBodyScroll();
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());

    /** 处理弹窗键盘事件，支持 Escape 关闭及 Tab 焦点循环限制。 */
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && isTopmostModal(dialogRef.current)) {
        event.preventDefault();
        onClose();
        return;
      }
      trapModalFocus(event, dialogRef.current);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      unlock();
      window.requestAnimationFrame(() => previousFocusRef.current?.focus({ preventScroll: true }));
    };
  }, [onClose]);

  /** 提交地图名称与比例尺表单，忽略空名称提交。 */
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSubmit(trimmed, scale);
  }

  return (
    <div
      className="ws-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-map-dialog-title"
        className="ws-dialog-surface ws-popover-enter ws-panel-padding w-full max-w-md"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="ws-section-icon">
              <Map size={18} />
            </span>
            <h2 id="create-map-dialog-title" className="text-lg font-semibold text-[var(--text)]">
              {mode === "edit" ? t("map.renameMap") : t("map.createTitle")}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
            aria-label={t("common.close")}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <label className="block">
            <span className="ws-field-label">{t("map.mapName")}</span>
            <input
              ref={inputRef}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("map.namePrompt")}
              className="ws-input mt-2 h-11 w-full rounded-[var(--radius-control)] px-3 text-sm"
              required
            />
          </label>

          <div>
            <span className="ws-field-label">{t("map.scale")}</span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {MAP_SCALES.map((item) => {
                const selected = scale === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setScale(item)}
                    aria-pressed={selected}
                    className={`min-h-9 rounded-[var(--radius-control)] border px-2.5 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                        : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                    }`}
                  >
                    {t(`map.scale.${item}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="ws-button-secondary h-10 rounded-[var(--radius-control)] px-4 text-sm font-semibold"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="ws-button-primary h-10 rounded-[var(--radius-control)] px-5 text-sm font-semibold disabled:opacity-40"
            >
              {mode === "edit" ? t("common.save") : t("common.create")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
