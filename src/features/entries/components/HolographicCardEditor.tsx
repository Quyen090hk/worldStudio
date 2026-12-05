import { useEffect, useRef, useState } from "react";
import { FolderOpen, Trash2, Upload } from "lucide-react";
import { useI18n } from "../../../shared/i18n";
import type { HolographicCard } from "../holographicCard";
import { importRuicCard } from "../actions/importRuicCard";
import { CardImportError } from "../ruicCardImport";
import { HolographicCardView } from "./HolographicCardView";

/** 全息角色卡编辑与导入组件，支持文件夹或多文件导入 RUIC 卡包及预览 */
export function HolographicCardEditor({ card, onChange, onBusyChange }: { card?: HolographicCard; onChange: (card: HolographicCard | undefined) => void; onBusyChange: (busy: boolean) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const folderInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const onBusyRef = useRef(onBusyChange);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { onBusyRef.current = onBusyChange; }, [onBusyChange]);
  useEffect(() => () => { controller.current?.abort(); onBusyRef.current(false); }, []);

  /** 校验并异步导入用户选择的 RUIC 卡包文件列表 */
  async function importFiles(files: File[]) {
    if (!files.length || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true); setError(""); onBusyChange(true);
    try {
      const imported = await importRuicCard(files, abort.signal);
      if (!abort.signal.aborted) onChangeRef.current(imported);
    } catch (cause) {
      if (!abort.signal.aborted) setError(cause instanceof CardImportError ? t(`holo.error.${cause.code}`, { detail: cause.detail }) : t("holo.error.storage"));
    } finally {
      controller.current = null;
      if (!abort.signal.aborted) { setBusy(false); onBusyChange(false); }
    }
  }

  return <section className="mt-5 border-t border-[var(--border)] pt-4">
    <h3 className="text-sm font-semibold">{t("holo.title")}</h3>
    <p className="mt-1 text-xs leading-relaxed text-[var(--text-faint)]">{t("holo.importHelp")}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => folderInput.current?.click()} className="flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-xs font-semibold disabled:opacity-50"><FolderOpen size={15} />{busy ? t("holo.importing") : t("holo.importFolder")}</button>
      <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className="flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-xs font-semibold disabled:opacity-50"><Upload size={15} />{t("holo.importFiles")}</button>
      {card ? <button type="button" disabled={busy} onClick={() => { onChange(undefined); setError(""); }} aria-label={t("holo.remove")} className="ml-auto px-2 text-red-400"><Trash2 size={15} /></button> : null}
    </div>
    <input ref={folderInput} type="file" aria-label={t("holo.importFolder")} className="hidden" multiple {...{ webkitdirectory: "", directory: "" }} onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void importFiles(files); }} />
    <input ref={fileInput} type="file" aria-label={t("holo.importFiles")} className="hidden" accept=".json,.png" multiple onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void importFiles(files); }} />
    {error ? <p role="alert" className="mt-2 text-xs text-red-400">{error}</p> : null}
    {card ? <div className="mt-3"><p className="mb-2 text-xs text-[var(--text-muted)]">{card.title}</p><HolographicCardView key={JSON.stringify(card)} card={card} /></div> : null}
  </section>;
}
