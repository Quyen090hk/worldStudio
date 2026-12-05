import { Plus, Save, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useI18n } from "../../../shared/i18n";
import { useSoftDialog } from "../../../shared/components/softDialogContext";
import type { TimelineEra, TimelineEraInput } from "../types";

/** 时代定义与编辑侧边抽屉组件，支持创建或修改时间线历史时代。 */
export function EraComposer({
  initialEra,
  createEra,
  updateEra,
  close,
}: {
  initialEra?: TimelineEra;
  createEra: (input: TimelineEraInput) => string;
  updateEra?: (id: string, patch: Partial<TimelineEraInput>) => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const dialog = useSoftDialog();
  const initialName = initialEra?.name ?? "";
  const initialStart = initialEra ? String(initialEra.startYear) : "0";
  const initialEnd = initialEra ? String(initialEra.endYear) : "100";
  const initialDesc = initialEra?.description ?? "";
  const initialColor = initialEra?.color ?? "#9b8ac4";

  const [name, setName] = useState(initialName);
  const [startYear, setStartYear] = useState(initialStart);
  const [endYear, setEndYear] = useState(initialEnd);
  const [description, setDescription] = useState(initialDesc);
  const [color, setColor] = useState(initialColor);

  const isDirty =
    name !== initialName ||
    startYear !== initialStart ||
    endYear !== initialEnd ||
    description !== initialDesc ||
    color !== initialColor;

  const requestClose = useCallback(async () => {
    if (!isDirty) {
      close();
      return;
    }
    const confirmed = await dialog.confirm({
      message: t("timeline.unsavedConfirm"),
      confirmLabel: t("common.confirm"),
    });
    if (confirmed) close();
  }, [close, dialog, isDirty, t]);

  useEffect(() => {
    /** 监听 Escape 键以触发关闭确认流程。 */
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        event.preventDefault();
        void requestClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [requestClose]);

  /** 校验表单输入并提交时代创建或更新数据，随后关闭抽屉。 */
  function submit() {
    const start = Number(startYear);
    const end = Number(endYear);
    if (!name.trim() || !Number.isFinite(start) || !Number.isFinite(end)) return;
    const payload: TimelineEraInput = {
      name: name.trim(),
      startYear: Math.min(start, end),
      endYear: Math.max(start, end),
      description,
      color,
    };
    if (initialEra && updateEra) {
      updateEra(initialEra.id, payload);
    } else {
      createEra(payload);
    }
    close();
  }

  return (
    <aside className="ws-panel-enter-right absolute bottom-3 left-3 right-3 top-3 z-40 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] p-4 shadow-2xl sm:left-auto sm:w-80">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.15em] text-[var(--text-faint)]">{t("timeline.structure")}</p>
          <h3 className="mt-1 text-lg font-semibold">{initialEra ? t("timeline.editEra") : t("timeline.defineAnEra")}</h3>
        </div>
        <button type="button" onClick={() => void requestClose()} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-faint)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]" aria-label={t("common.close")} title={t("common.close")}><X size={16} /></button>
      </div>
      <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{t("timeline.eraComposerHelp")}</p>
      <div className="mt-5 space-y-3">
        <label className="block text-xs text-[var(--text-faint)]">
          {t("timeline.eraNameLabel")}
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t("timeline.eraName")} className="ws-input mt-1 h-10 w-full rounded-md px-2 text-xs" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-[var(--text-faint)]">{t("timeline.begins")}<input type="number" value={startYear} onChange={(event) => setStartYear(event.target.value)} className="ws-input mt-1 h-10 w-full rounded-md px-2 text-xs" /></label>
          <label className="block text-xs text-[var(--text-faint)]">{t("timeline.ends")}<input type="number" value={endYear} onChange={(event) => setEndYear(event.target.value)} className="ws-input mt-1 h-10 w-full rounded-md px-2 text-xs" /></label>
        </div>
        <label className="flex items-center justify-between text-xs text-[var(--text-faint)]">
          {t("timeline.eraColor")}
          <input type="color" value={color} onChange={(event) => setColor(event.target.value)} className="h-8 w-12 rounded border-0 bg-transparent" />
        </label>
        <label className="block text-xs text-[var(--text-faint)]">
          {t("timeline.eraCharacter")}
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} placeholder={t("timeline.eraDescription")} className="ws-input mt-1 w-full rounded-md p-2 text-xs" />
        </label>
        <button type="button" onClick={submit} disabled={!name.trim()} className="ws-button-primary flex h-10 w-full items-center justify-center gap-2 rounded-md text-xs font-semibold disabled:opacity-40">{initialEra ? <Save size={14} /> : <Plus size={14} />}{initialEra ? t("timeline.saveChanges") : t("timeline.establishEra")}</button>
      </div>
    </aside>
  );
}
