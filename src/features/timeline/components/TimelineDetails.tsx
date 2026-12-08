import { Camera, ExternalLink, Focus, ImagePlus, Map as MapIcon, Pencil, Swords, Trash2, X } from "lucide-react";
import { useRef } from "react";
import { useI18n } from "../../../shared/i18n";
import { renderSnapshotThumbnailDataUrl } from "../../map/generator/renderMapCanvas";
import { resolveActiveStageBundle, useMapStore } from "../../map/stores/useMapStore";
import { useTimelineStore } from "../stores/useTimelineStore";
import { formatWorldYear, type ResolvedTimelineItem } from "../timelineModel";
import type { WorldYearFormat } from "../types";
import { compressImageFileToDataUrl } from "../utils/previewImage";

type RelationshipSummary = {
  id: string;
  sourceEntryId: string;
  targetEntryId: string;
  type: string;
  inverseLabel: string;
};

/** 时间线事件详情侧边栏组件，支持预览图上传/灯箱查看、绑定地图快照跳转、时间与关联关系编辑。 */
export function TimelineDetails({
  item,
  yearFormat,
  laneName,
  relationships,
  editItem,
  deleteItem,
  updatePreviewImage,
  openMapSnapshot,
  openLightbox,
  close,
  openEntry,
  openGraph,
}: {
  item: ResolvedTimelineItem;
  yearFormat: WorldYearFormat;
  laneName: string;
  relationships: RelationshipSummary[];
  editItem?: () => void;
  deleteItem: (id: string) => void;
  updatePreviewImage?: (dataUrl: string | null) => void;
  openMapSnapshot?: (mapId: string, snapshotId: string) => void;
  openLightbox?: (dataUrl: string, title: string) => void;
  close: () => void;
  openEntry: () => void;
  openGraph: () => void;
}) {
  const { locale, t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const maps = useMapStore((s) => s.maps);
  const activeMapId = useMapStore((s) => s.activeMapId);
  const generatedMaps = useMapStore((s) => s.generatedMaps);
  const snapshots = useMapStore((s) => s.snapshots);
  const createSnapshot = useMapStore((s) => s.createSnapshot);
  const updateItem = useTimelineStore((s) => s.updateItem);

  const boundSnap = item.mapSnapshotId
    ? snapshots.find((s) => s.id === item.mapSnapshotId) ?? null
    : null;
  const boundMap = item.mapId ? maps.find((m) => m.id === item.mapId) ?? null : null;
  const targetGeneratedMapId = generatedMaps[activeMapId]
    ? activeMapId
    : (Object.keys(generatedMaps)[0] ?? null);
  const previewSrc = item.previewImageDataUrl || boundSnap?.previewDataUrl || null;
  const warzoneCount = boundSnap
    ? Object.values(boundSnap.provinces).filter((p) => p.status === "warzone" || p.status === "besieged").length
    : 0;

  /** 为当前未绑定地图快照的时间轴事件在生成式地图上即时创建快照并双向绑定。 */
  function handleCreateSnapshotForEvent() {
    if (item.source !== "entry" || boundSnap || !targetGeneratedMapId) return;
    const mapState = useMapStore.getState();
    const { generated, bundle } = resolveActiveStageBundle(mapState, targetGeneratedMapId);
    const mapRecord = maps.find((m) => m.id === targetGeneratedMapId);
    const previewDataUrl = generated && bundle
      ? renderSnapshotThumbnailDataUrl(
          generated,
          bundle.states,
          bundle.provinces,
          null,
          mapRecord?.viewStyle ?? "hybrid",
        )
      : null;
    const snapshotId = createSnapshot({
      mapId: targetGeneratedMapId,
      title: item.title,
      year: item.startYear,
      summary: item.summary,
      timelineItemId: item.id,
      previewDataUrl: item.previewImageDataUrl || previewDataUrl,
    });
    if (!snapshotId) return;
    updateItem(item.id, {
      mapId: targetGeneratedMapId,
      mapSnapshotId: snapshotId,
      ...(item.previewImageDataUrl || !previewDataUrl ? {} : { previewImageDataUrl: previewDataUrl }),
    });
    openMapSnapshot?.(targetGeneratedMapId, snapshotId);
  }

  const related = item.focusEntryId
    ? relationships.filter(
        (relationship) =>
          relationship.sourceEntryId === item.focusEntryId ||
          relationship.targetEntryId === item.focusEntryId,
      )
    : [];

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
          if (!file || !updatePreviewImage) return;
          try {
            const url = await compressImageFileToDataUrl(file);
            updatePreviewImage(url);
          } catch {
            // ignore invalid image
          }
        }}
      />

      <div className="flex items-start gap-3">
        <span className="mt-1 h-3 w-3 rounded-full" style={{ background: item.color }} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[.15em] text-[var(--text-faint)]">
            {item.source === "relationship"
              ? t("timeline.graphRelationship")
              : item.lane === "Relationships"
                ? t("timeline.relationships")
                : laneName}
          </p>
          <h3 className="mt-1 text-lg font-semibold">{item.title}</h3>
        </div>
        <button type="button" onClick={close} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-faint)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]" aria-label={t("common.close")} title={t("common.close")}><X size={16} /></button>
      </div>

      {/* 预览图片区域 */}
      {previewSrc ? (
        <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]">
          <img
            src={previewSrc}
            alt={item.title}
            onClick={() => openLightbox?.(previewSrc, item.title)}
            style={{ aspectRatio: "16 / 9", cursor: "zoom-in" }}
            className="w-full object-cover"
          />
          {item.source === "entry" && updatePreviewImage ? (
            <div className="flex items-center justify-between border-t border-[var(--border)] px-2.5 py-1.5 text-xs">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <ImagePlus size={12} />
                {t("timeline.replacePreviewImage")}
              </button>
              {item.previewImageDataUrl ? (
                <button
                  type="button"
                  onClick={() => updatePreviewImage(null)}
                  className="text-red-500 hover:underline"
                >
                  {t("timeline.removePreviewImage")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : item.source === "entry" && updatePreviewImage ? (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="mt-3 flex h-20 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          <ImagePlus size={15} />
          {t("timeline.addPreviewImage")}
        </button>
      ) : null}

      {/* 关联地图快照卡片 / 从事件一键创建快照 */}
      {boundSnap && item.mapId ? (
        <div className="mt-3 rounded-xl border border-[var(--border-strong)] bg-[var(--accent-soft)] p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)]">
              <MapIcon size={13} className="text-[var(--accent)]" />
              {boundMap?.name ?? t("map.worldAtlas")}
            </span>
            {warzoneCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-bold text-red-500">
                <Swords size={10} />
                {t("map.warzonesCountLabel", { count: warzoneCount })}
              </span>
            ) : null}
          </div>
          {openMapSnapshot ? (
            <button
              type="button"
              onClick={() => openMapSnapshot(item.mapId!, boundSnap.id)}
              className="ws-button-primary mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold"
            >
              <ExternalLink size={12} />
              {t("timeline.openSnapshotOnMap")}
            </button>
          ) : null}
        </div>
      ) : item.source === "entry" && targetGeneratedMapId ? (
        <button
          type="button"
          onClick={handleCreateSnapshotForEvent}
          className="ws-button-secondary mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold"
        >
          <Camera size={13} />
          {t("timeline.createMapSnapshotForEvent")}
        </button>
      ) : null}

      <p className="mt-4 text-sm font-semibold">
        {formatWorldYear(item.startYear, locale, yearFormat)}
        {item.endYear !== null ? ` — ${formatWorldYear(item.endYear, locale, yearFormat)}` : ""}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2">
          <span className="block text-[var(--text-faint)]">{t("timeline.significance")}</span>
          <b className="mt-1 block tracking-[.12em]">{"★".repeat(item.importance)}{"☆".repeat(5 - item.importance)}</b>
        </div>
        <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2">
          <span className="block text-[var(--text-faint)]">{t("timeline.status")}</span>
          <b className="mt-1 block">{t(`timeline.${item.certainty}`)}</b>
        </div>
      </div>
      {item.entryType ? <p className="mt-2 text-xs text-[var(--text-faint)]">{t("timeline.canonicalSource", { type: t(`type.${item.entryType}`) })}</p> : null}
      <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{item.summary || t("timeline.noNote")}</p>
      {item.tags.length ? <div className="mt-3 flex flex-wrap gap-1">{item.tags.map((tag) => <span key={tag} className="rounded-full bg-[var(--surface-muted)] px-2 py-1 text-xs">#{tag}</span>)}</div> : null}
      <div className="mt-5 grid grid-cols-2 gap-2">
        {item.entryId ? <button type="button" onClick={openEntry} className="ws-button-primary h-9 rounded-md text-xs">{t("timeline.openEntry")}</button> : null}
        <button type="button" onClick={openGraph} className="ws-button-secondary flex h-9 items-center justify-center gap-2 rounded-md text-xs"><Focus size={13} />{t("timeline.localGraph")}</button>
      </div>
      <p className="mt-6 text-xs font-semibold uppercase tracking-[.15em] text-[var(--text-faint)]">{t("timeline.connectedKnowledge", { count: related.length })}</p>
      <div className="mt-2 space-y-1">
        {related.slice(0, 8).map((relationship) => <div key={relationship.id} className="rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">{relationship.sourceEntryId === item.focusEntryId ? relationship.type : relationship.inverseLabel}</div>)}
      </div>
      {item.source === "entry" ? (
        <div className="mt-6 flex gap-2">
          {editItem ? (
            <button type="button" onClick={editItem} className="ws-button-secondary flex h-9 flex-1 items-center justify-center gap-2 rounded-md text-xs font-semibold">
              <Pencil size={13} />
              {t("common.edit")}
            </button>
          ) : null}
          <button type="button" onClick={() => { deleteItem(item.id); close(); }} className="flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-red-500/10 text-xs font-semibold text-red-500"><Trash2 size={13} />{t("timeline.removeFromChronicle")}</button>
        </div>
      ) : <p className="mt-6 text-xs leading-4 text-[var(--text-faint)]">{t("timeline.generatedRelationshipHelp")}</p>}
    </aside>
  );
}
