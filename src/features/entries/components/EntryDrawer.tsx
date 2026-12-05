import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { motion } from "motion/react";
import { Save, Trash2, X } from "lucide-react";

import { useEntryStore } from "../stores/useEntryStore";
import { deleteEntryCascade } from "../actions/deleteEntryCascade";
import type { EntryMedia, EntryProperty, EntryType } from "../types";
import { EntryTypeBadge } from "./EntryTypeBadge";
import { useI18n } from "../../../shared/i18n";
import { useSoftDialog } from "../../../shared/components/softDialogContext";
import { EntryPropertiesEditor } from "./EntryPropertiesEditor";
import { EntryMediaEditor } from "./EntryMediaEditor";
import { waitForEntryStateWrites } from "../stores/normalizedEntryStateStorage";
import { isTopmostModal, trapModalFocus } from "../../../shared/components/modalFocus";

const entryTypes: EntryType[] = [
  "Character",
  "Location",
  "Organization",
  "Item",
  "Event",
];

type EntryDrawerDraft = {
  key: string;
  title: string;
  type: EntryType;
  summary: string;
  tagsText: string;
  properties: EntryProperty[];
  media: EntryMedia;
};

/** 解析逗号分隔的标签字符串，去除前导 # 号并去重 */
function parseTags(value: string) {
  const tags = value
    .split(/[,，]/)
    .map((tag) => tag.trim().replace(/^#+/, ""))
    .filter(Boolean);

  return Array.from(new Set(tags));
}

/** 条目新建与编辑侧边抽屉组件，管理表单草稿、未保存离开确认与级联删除 */
export function EntryDrawer({ editingEntryId }: { editingEntryId: string | null }) {
  const entries = useEntryStore((state) => state.entries);
  const drawerSession = useEntryStore((state) => state.drawerSession);
  const drawerMode = useEntryStore((state) => state.drawerMode);

  const closeDrawer = useEntryStore((state) => state.closeDrawer);
  const createEntry = useEntryStore((state) => state.createEntry);
  const updateEntry = useEntryStore((state) => state.updateEntry);
  const { t } = useI18n();
  const dialog = useSoftDialog();

  const editingEntry = useMemo(
    () => entries.find((entry) => entry.id === editingEntryId),
    [entries, editingEntryId]
  );

  const draftKey = `${drawerSession}:${drawerMode}:${editingEntryId ?? "new"}`;
  const initialDraft: EntryDrawerDraft = {
    key: draftKey,
    title: drawerMode === "edit" ? (editingEntry?.title ?? "") : "",
    type:
      drawerMode === "edit" ? (editingEntry?.type ?? "Character") : "Character",
    summary: drawerMode === "edit" ? (editingEntry?.summary ?? "") : "",
    tagsText:
      drawerMode === "edit" ? (editingEntry?.tags.join(", ") ?? "") : "",
    properties: drawerMode === "edit" ? structuredClone(editingEntry?.properties ?? []) : [],
    media: drawerMode === "edit" ? structuredClone(editingEntry?.media ?? {}) : {},
  };
  const [draft, setDraft] = useState<EntryDrawerDraft>(initialDraft);
  const [saving, setSaving] = useState(false);
  const [importingCard, setImportingCard] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const savingRef = useRef(false);
  const confirmingCloseRef = useRef(false);
  const pendingCreatedEntryIdRef = useRef<string | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const activeDraft = draft.key === draftKey ? draft : initialDraft;
  const { title, type, summary, tagsText, properties, media } = activeDraft;
  const hasChanges = JSON.stringify(activeDraft) !== JSON.stringify(initialDraft);

  const requestClose = useCallback(async () => {
    if (savingRef.current || confirmingCloseRef.current) return;
    if (hasChanges || importingCard || saveError) {
      confirmingCloseRef.current = true;
      try {
        const discard = await dialog.confirm({
          title: t("entry.unsavedTitle"),
          message: t("entry.unsavedMessage"),
          confirmLabel: t("entry.discardChanges"),
          danger: true,
        });
        if (discard) closeDrawer();
      } finally {
        confirmingCloseRef.current = false;
      }
    } else closeDrawer();
  }, [closeDrawer, dialog, hasChanges, importingCard, saveError, t]);
  const requestCloseRef = useRef(requestClose);
  useEffect(() => { requestCloseRef.current = requestClose; }, [requestClose]);

  useEffect(() => {
    if (!hasChanges && !importingCard && !saveError) return;
    /** 存在未保存修改时阻止浏览器直接关闭或刷新页面 */
    const protectChanges = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectChanges);
    return () => window.removeEventListener("beforeunload", protectChanges);
  }, [hasChanges, importingCard, saveError]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
    /** 处理抽屉打开时的 Escape 关闭与模态框焦点陷阱按键事件 */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isTopmostModal(drawerRef.current)) return;
      if (event.key === "Escape" && !savingRef.current) {
        event.preventDefault();
        void requestCloseRef.current();
        return;
      }
      trapModalFocus(event, drawerRef.current);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  /** 基于当前激活草稿合并局部表单字段更新 */
  function updateDraft(patch: Partial<Omit<EntryDrawerDraft, "key">>) {
    setDraft({ ...activeDraft, ...patch });
  }

  /** 提交条目表单以创建或更新条目，并等待持久化写操作完成 */
  async function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (savingRef.current || importingCard) return;

    const input = {
      title: title.trim() || t("entry.untitled"),
      type,
      summary: summary.trim(),
      content: drawerMode === "edit" && editingEntry ? editingEntry.content : "",
      tags: parseTags(tagsText),
      properties,
      media,
    };

    savingRef.current = true;
    setSaving(true);
    setSaveError(false);
    try {
      if (drawerMode === "edit" && editingEntry) {
        updateEntry(editingEntry.id, input);
      } else if (pendingCreatedEntryIdRef.current) {
        updateEntry(pendingCreatedEntryIdRef.current, input);
      } else {
        pendingCreatedEntryIdRef.current = createEntry(input);
      }
      await waitForEntryStateWrites();
      closeDrawer();
    } catch {
      setSaveError(true);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  /** 二次确认后级联删除当前正在编辑的条目 */
  async function handleDelete() {
    if (!editingEntry) return;

    const confirmed = await dialog.confirm({ message: t("entry.deleteConfirm", { title: editingEntry.title }), danger: true, confirmLabel: t("common.delete") });

    if (confirmed) {
      deleteEntryCascade(editingEntry.id);
    }
  }

  return (
    <>
      <motion.div
        key="entry-drawer-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={() => void requestClose()}
        className="fixed inset-0 z-[60] bg-[color-mix(in_srgb,var(--text)_24%,transparent)] backdrop-blur-[2px]"
      />

      <motion.aside
        ref={drawerRef}
        key="entry-drawer"
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 16 }}
        transition={{ type: "spring", stiffness: 380, damping: 35, mass: 0.8 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="entry-drawer-title"
        className="ws-dialog-surface fixed inset-2 z-[65] flex flex-col overflow-hidden sm:bottom-4 sm:left-auto sm:right-4 sm:top-4 sm:w-[min(40rem,calc(100vw-2rem))]"
      >
        <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
          <header className="border-b border-[var(--border)] px-4 py-4 sm:px-6 sm:py-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="ws-eyebrow">
                  {drawerMode === "edit" ? t("entry.editEntry") : t("entry.newEntry")}
                </p>

                <h2 id="entry-drawer-title" className="ws-display mt-2 text-2xl font-semibold leading-tight text-[var(--text)] sm:text-3xl">
                  {drawerMode === "edit"
                    ? editingEntry?.title ?? "Entry"
                    : t("entry.createLore")}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => void requestClose()}
                disabled={saving}
                className="ws-icon-button"
                aria-label={t("entry.closeDrawer")}
              >
                <X size={18} strokeWidth={1.8} />
              </button>
            </div>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6">
            <label className="block">
              <div className="mb-2 text-sm font-semibold text-[var(--text)]">
                {t("common.title")}
              </div>

              <input
                ref={titleRef}
                value={title}
                onChange={(event) => updateDraft({ title: event.target.value })}
                placeholder={t("entry.entryTitle")}
                className="ws-input h-12 w-full px-4 text-sm"
              />
            </label>

            <div>
              <div className="mb-2 text-sm font-semibold text-[var(--text)]">
                {t("common.type")}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {entryTypes.map((entryType) => {
                  const selected = type === entryType;

                  return (
                    <button
                      key={entryType}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateDraft({ type: entryType })}
                      className={[
                        "rounded-[var(--radius-control)] border px-3 py-3 text-left transition",
                        selected
                          ? "border-[color-mix(in_srgb,var(--accent)_42%,transparent)] bg-[var(--accent-soft)]"
                          : "border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)]",
                      ].join(" ")}
                    >
                      <EntryTypeBadge type={entryType} />

                      <div className="mt-2 text-xs leading-5 text-[var(--text-muted)]">
                        {t(`entry.type${entryType}`)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block">
              <div className="mb-2 text-sm font-semibold text-[var(--text)]">
                {t("entry.summary")}
              </div>

              <textarea
                value={summary}
                onChange={(event) =>
                  updateDraft({ summary: event.target.value })
                }
                placeholder={t("entry.summaryPlaceholder")}
                rows={4}
                className="ws-input w-full resize-none px-4 py-3 text-sm leading-6"
              />
            </label>

            <label className="block">
              <div className="mb-2 text-sm font-semibold text-[var(--text)]">
                {t("common.tags")}
              </div>

              <input
                value={tagsText}
                onChange={(event) =>
                  updateDraft({ tagsText: event.target.value })
                }
                placeholder={t("entry.tagsPlaceholder")}
                className="ws-input h-12 w-full px-4 text-sm"
              />

              <p className="mt-2 text-xs leading-5 text-[var(--text-muted)]">
                {t("entry.tagsHelp")}
              </p>
            </label>

            {(type === "Character" || type === "Location" || type === "Organization") ? <>
              <EntryMediaEditor key={draftKey} type={type} media={media} onChange={(value) => updateDraft({ media: value, title: title || value.holographicCard?.title || "", summary: summary || value.holographicCard?.description || "" })} onBusyChange={setImportingCard} />
              <EntryPropertiesEditor type={type} properties={properties} entries={entries.filter((entry) => entry.id !== editingEntryId)} onChange={(value) => updateDraft({ properties: value })} />
            </> : null}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3 sm:gap-3 sm:px-6 sm:py-4">
            {saveError ? <p role="alert" className="w-full text-sm text-red-600 dark:text-red-300">{t("entry.saveFailed")}</p> : null}
            {drawerMode === "edit" ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="ws-danger-button flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
              >
                <Trash2 size={16} strokeWidth={1.75} />
                {t("common.delete")}
              </button>
            ) : (
              <div />
            )}

            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => void requestClose()}
                disabled={saving}
                className="ws-button-secondary h-11 rounded-full px-4 text-sm font-semibold"
              >
                {t("common.cancel")}
              </button>

              <button
                type="submit"
                disabled={saving || importingCard}
                className="ws-button-primary flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
              >
                <Save size={16} strokeWidth={1.75} />
                {importingCard ? t("holo.importing") : saving ? t("entry.saving") : drawerMode === "edit" ? t("common.saveChanges") : t("common.createEntry")}
              </button>
            </div>
          </footer>
        </form>
      </motion.aside>
    </>
  );
}
