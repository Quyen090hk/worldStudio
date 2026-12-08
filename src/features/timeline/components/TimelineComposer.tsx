import { ImagePlus, Plus, Save, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useI18n } from "../../../shared/i18n";
import { SelectMenu } from "../../../shared/components/SelectMenu";
import { useSoftDialog } from "../../../shared/components/softDialogContext";
import type { EntryType } from "../../entries/types";
import { useMapStore } from "../../map/stores/useMapStore";
import type { TimelineCategory, TimelineCertainty, TimelineItem, TimelineItemInput, TimelineLane } from "../types";
import { compressImageFileToDataUrl } from "../utils/previewImage";

type TimelineComposerProps = {
  entries: Array<{ id: string; title: string; type: EntryType }>;
  lanes: TimelineLane[];
  initialItem?: TimelineItem;
  defaultEntryId?: string;
  createItem: (input: TimelineItemInput) => string;
  updateItem?: (id: string, patch: Partial<TimelineItemInput>) => void;
  close: () => void;
  created: (id: string, year: number) => void;
};

/** 时间线事件创建与编辑侧边抽屉组件，支持关联词条、年份范围、绑定地图快照及上传预览图片。 */
export function TimelineComposer({
  entries,
  lanes,
  initialItem,
  defaultEntryId,
  createItem,
  updateItem,
  close,
  created,
}: TimelineComposerProps) {
  const { t } = useI18n();
  const dialog = useSoftDialog();
  const maps = useMapStore((s) => s.maps);
  const snapshots = useMapStore((s) => s.snapshots);
  const updateSnapshot = useMapStore((s) => s.updateSnapshot);
  const fileRef = useRef<HTMLInputElement>(null);

  const initialEntryId = initialItem?.entryId ?? defaultEntryId ?? "";
  const initialTitle = initialItem?.title ?? (defaultEntryId ? entries.find((entry) => entry.id === defaultEntryId)?.title ?? "" : "");
  const initialStart = initialItem ? String(initialItem.startYear) : "0";
  const initialEnd = initialItem?.endYear !== null && initialItem?.endYear !== undefined ? String(initialItem.endYear) : "";
  const initialDesc = initialItem?.description ?? "";
  const initialCategory = initialItem?.category ?? lanes[0]?.id ?? "Other";
  const initialColor = initialItem?.color ?? "";
  const initialImportance = initialItem?.importance ?? 3;
  const initialCertainty = initialItem?.certainty ?? "canon";
  const initialSnapshotId = initialItem?.mapSnapshotId ?? "";
  const initialPreviewUrl = initialItem?.previewImageDataUrl ?? "";

  const [entryId, setEntryId] = useState(initialEntryId);
  const [title, setTitle] = useState(initialTitle);
  const [startYear, setStartYear] = useState(initialStart);
  const [endYear, setEndYear] = useState(initialEnd);
  const [description, setDescription] = useState(initialDesc);
  const [category, setCategory] = useState<TimelineCategory>(initialCategory);
  const [color, setColor] = useState(initialColor);
  const [importance, setImportance] = useState<1 | 2 | 3 | 4 | 5>(initialImportance);
  const [certainty, setCertainty] = useState<TimelineCertainty>(initialCertainty);
  const [mapSnapshotId, setMapSnapshotId] = useState(initialSnapshotId);
  const [previewImageDataUrl, setPreviewImageDataUrl] = useState(initialPreviewUrl);

  const isDirty =
    entryId !== initialEntryId ||
    title !== initialTitle ||
    startYear !== initialStart ||
    endYear !== initialEnd ||
    description !== initialDesc ||
    category !== initialCategory ||
    color !== initialColor ||
    importance !== initialImportance ||
    certainty !== initialCertainty ||
    mapSnapshotId !== initialSnapshotId ||
    previewImageDataUrl !== initialPreviewUrl;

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

  /** 选择要绑定的地图快照并自动补全年份与预览图。 */
  function handleSnapshotSelect(nextSnapId: string) {
    setMapSnapshotId(nextSnapId);
    const snap = snapshots.find((s) => s.id === nextSnapId);
    if (!snap) return;
    if (!previewImageDataUrl && snap.previewDataUrl) {
      setPreviewImageDataUrl(snap.previewDataUrl);
    }
    if (!initialItem && startYear === "0") {
      setStartYear(String(snap.year));
    }
  }

  /** 校验并组装事件数据，执行创建或更新后通知父级定位到目标年份。 */
  function submit() {
    const start = Number(startYear);
    const end = endYear.trim() ? Number(endYear) : null;
    const linkedEntry = entries.find((entry) => entry.id === entryId);
    const resolvedTitle = title.trim() || linkedEntry?.title || "";
    if (!resolvedTitle || !Number.isFinite(start) || (end !== null && !Number.isFinite(end))) return;

    const boundSnap = mapSnapshotId ? snapshots.find((s) => s.id === mapSnapshotId) : undefined;
    const payload: TimelineItemInput = {
      entryId: entryId || null,
      title: resolvedTitle,
      startYear: Math.min(start, end ?? start),
      endYear: end === null ? null : Math.max(start, end),
      description,
      color: color || null,
      category,
      importance,
      certainty,
      mapId: boundSnap?.mapId ?? null,
      mapSnapshotId: boundSnap?.id ?? null,
      previewImageDataUrl: previewImageDataUrl || null,
    };
    if (initialItem && updateItem) {
      updateItem(initialItem.id, payload);
      if (boundSnap) updateSnapshot(boundSnap.id, { timelineItemId: initialItem.id });
      created(initialItem.id, payload.startYear);
      return;
    }
    const id = createItem(payload);
    if (boundSnap) updateSnapshot(boundSnap.id, { timelineItemId: id });
    created(id, payload.startYear);
  }

  return (
    <aside className="ws-panel-enter-right absolute bottom-3 left-3 right-3 top-3 z-40 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] p-4 shadow-2xl sm:left-auto sm:w-80">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          try {
            const url = await compressImageFileToDataUrl(file);
            setPreviewImageDataUrl(url);
          } catch {
            // ignore invalid image
          }
        }}
      />

      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.15em] text-[var(--text-faint)]">{t("timeline.eyebrow")}</p>
          <h3 className="mt-1 text-lg font-semibold">{initialItem ? t("timeline.editEvent") : t("timeline.recordHistoricalEvent")}</h3>
        </div>
        <button type="button" onClick={() => void requestClose()} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-faint)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]" aria-label={t("common.close")} title={t("common.close")}><X size={16} /></button>
      </div>
      <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{t("timeline.composerHelp")}</p>
      <div className="mt-5 space-y-3">
        <label className="block text-xs text-[var(--text-faint)]">
          {t("timeline.eventTitle")}
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("timeline.eventTitlePlaceholder")} className="ws-input mt-1 h-10 w-full rounded-md px-2 text-xs" />
        </label>
        <div className="text-xs text-[var(--text-faint)]">
          {t("timeline.linkedEntry")}
          <SelectMenu value={entryId} onChange={setEntryId} ariaLabel={t("timeline.linkedEntry")} className="mt-1 h-10 w-full" buttonClassName="rounded-md px-2 text-xs" options={[{ value: "", label: t("timeline.noLinkedEntry") }, ...entries.map((entry) => ({ value: entry.id, label: `${entry.title} · ${t(`type.${entry.type}`)}` }))]} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-[var(--text-faint)]">{t("timeline.startYear")}<input type="number" value={startYear} onChange={(event) => setStartYear(event.target.value)} className="ws-input mt-1 h-10 w-full rounded-md px-2 text-xs" /></label>
          <label className="block text-xs text-[var(--text-faint)]">{t("timeline.endYear")}<input type="number" value={endYear} onChange={(event) => setEndYear(event.target.value)} placeholder={t("timeline.point")} className="ws-input mt-1 h-10 w-full rounded-md px-2 text-xs" /></label>
        </div>

        {/* 绑定地图快照 */}
        {snapshots.length > 0 ? (
          <div className="text-xs text-[var(--text-faint)]">
            {t("timeline.bindMapSnapshot")}
            <SelectMenu
              value={mapSnapshotId}
              onChange={handleSnapshotSelect}
              ariaLabel={t("timeline.bindMapSnapshot")}
              className="mt-1 h-10 w-full"
              buttonClassName="rounded-md px-2 text-xs"
              options={[
                { value: "", label: t("timeline.noMapSnapshot") },
                ...snapshots.map((snap) => {
                  const mapName = maps.find((m) => m.id === snap.mapId)?.name ?? "";
                  return {
                    value: snap.id,
                    label: `${mapName ? `${mapName} · ` : ""}${snap.year} · ${snap.title}`,
                  };
                }),
              ]}
            />
          </div>
        ) : null}

        {/* 预览图片上传/查看 */}
        <div className="text-xs text-[var(--text-faint)]">
          <span>{t("timeline.previewImageLabel")}</span>
          {previewImageDataUrl ? (
            <div className="mt-1 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
              <img src={previewImageDataUrl} alt={title} className="w-full object-cover" style={{ aspectRatio: "16 / 9" }} />
              <div className="flex justify-between px-2 py-1">
                <button type="button" onClick={() => fileRef.current?.click()} className="text-xs font-semibold text-[var(--text)] hover:underline">
                  {t("timeline.replacePreviewImage")}
                </button>
                <button type="button" onClick={() => setPreviewImageDataUrl("")} className="inline-flex items-center gap-1 text-xs text-red-500 hover:underline">
                  <Trash2 size={11} />
                  {t("timeline.removePreviewImage")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="mt-1 flex h-12 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--border-strong)] text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
            >
              <ImagePlus size={14} />
              {t("timeline.addPreviewImage")}
            </button>
          )}
        </div>

        <div className="text-xs text-[var(--text-faint)]">
          {t("timeline.threads")}
          <SelectMenu value={category} onChange={(value) => setCategory(value as TimelineCategory)} ariaLabel={t("timeline.threads")} className="mt-1 h-10 w-full" buttonClassName="rounded-md px-2 text-xs" options={lanes.map((lane) => ({ value: lane.id, label: lane.id === lane.name && ["Politics & Power", "Conflict", "Culture & Faith", "Exploration", "Catastrophe", "Lives", "Other"].includes(lane.id) ? t(`timeline.category.${lane.id}`) : lane.name }))} />
        </div>
        <label className="flex items-center justify-between text-xs text-[var(--text-faint)]">
          {t("timeline.eventColor")}
          <span className="flex items-center gap-2"><button type="button" onClick={() => setColor("")} className="text-xs underline">{t("timeline.useLaneColor")}</button><input type="color" value={color || lanes.find((lane) => lane.id === category)?.color || "#777780"} onChange={(event) => setColor(event.target.value)} className="h-8 w-12 rounded border-0 bg-transparent" /></span>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <div className="text-xs text-[var(--text-faint)]">
            {t("timeline.significance")}
            <SelectMenu value={String(importance)} onChange={(value) => setImportance(Number(value) as 1 | 2 | 3 | 4 | 5)} ariaLabel={t("timeline.significance")} className="mt-1 h-10 w-full" buttonClassName="rounded-md px-2 text-xs" options={[1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} · ${t(value === 1 ? "timeline.footnote" : value === 2 ? "timeline.minor" : value === 3 ? "timeline.notable" : value === 4 ? "timeline.major" : "timeline.worldShaping")}` }))} />
          </div>
          <div className="text-xs text-[var(--text-faint)]">
            {t("timeline.status")}
            <SelectMenu value={certainty} onChange={(value) => setCertainty(value as TimelineCertainty)} ariaLabel={t("timeline.status")} className="mt-1 h-10 w-full" buttonClassName="rounded-md px-2 text-xs" options={["canon", "rumored", "legendary"].map((value) => ({ value: value as TimelineCertainty, label: t(`timeline.${value}`) }))} />
          </div>
        </div>
        <label className="block text-xs text-[var(--text-faint)]">{t("timeline.note")}<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} className="ws-input mt-1 w-full rounded-md p-2 text-xs" placeholder={t("timeline.contextPlaceholder")} /></label>
        <button type="button" onClick={submit} disabled={(!title.trim() && !entryId) || startYear === ""} className="ws-button-primary flex h-10 w-full items-center justify-center gap-2 rounded-md text-xs font-semibold disabled:opacity-40">{initialItem ? <Save size={14} /> : <Plus size={14} />}{initialItem ? t("timeline.saveChanges") : t("timeline.addToChronicle")}</button>
      </div>
    </aside>
  );
}
