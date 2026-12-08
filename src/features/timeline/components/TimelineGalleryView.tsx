import { CalendarRange, ExternalLink, ImagePlus, Map as MapIcon, Pencil, Swords } from "lucide-react";
import { useI18n } from "../../../shared/i18n";
import { formatWorldYear, type ResolvedTimelineItem } from "../timelineModel";
import type { TimelineEra, WorldYearFormat } from "../types";
import type { MapHistoricalSnapshot, WorldMap } from "../../map/types";

/**
 * 时间轴历史快照画廊（故事板）视图：
 * - 按纪元分组展示 16:9 地图快照或上传预览图卡片；
 * - 展示对应历史阶段的交战区统计、重要性与事件摘要；
 * - 支持一键跳回地图编辑器加载该快照阶段或直接编辑事件。
 */
export function TimelineGalleryView({
  items,
  eras,
  yearFormat,
  maps,
  snapshots,
  selectedId,
  onSelect,
  onEdit,
  onOpenMapSnapshot,
  onUploadPreview,
  onPreviewLightbox,
}: {
  items: ResolvedTimelineItem[];
  eras: TimelineEra[];
  yearFormat: WorldYearFormat;
  maps: WorldMap[];
  snapshots: MapHistoricalSnapshot[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onEdit: (id: string) => void;
  onOpenMapSnapshot: (mapId: string, snapshotId: string) => void;
  onUploadPreview: (itemId: string) => void;
  onPreviewLightbox: (dataUrl: string, title: string) => void;
}) {
  const { locale, t } = useI18n();
  const mapById = new Map(maps.map((m) => [m.id, m]));
  const snapById = new Map(snapshots.map((s) => [s.id, s]));

  if (items.length === 0) {
    return (
      <div className="ws-empty-state flex min-h-[18rem] flex-col items-center justify-center">
        <CalendarRange className="text-[var(--text-faint)]" size={28} />
        <p className="mt-4 text-sm font-semibold">{t("timeline.unwritten")}</p>
        <p className="mt-2 max-w-sm text-xs leading-5 text-[var(--text-muted)]">{t("timeline.unwrittenHelp")}</p>
      </div>
    );
  }

  const sorted = [...items].sort((a, b) => a.startYear - b.startYear);
  const assigned = new Set<string>();
  const groups = [...eras]
    .sort((a, b) => a.startYear - b.startYear)
    .map((era) => {
      const groupItems = sorted.filter((item) => {
        const end = item.endYear ?? item.startYear;
        const hit = end >= era.startYear && item.startYear <= era.endYear;
        if (hit) assigned.add(item.id);
        return hit;
      });
      return {
        id: era.id,
        title: era.name,
        color: era.color,
        startYear: era.startYear,
        endYear: era.endYear,
        items: groupItems,
      };
    })
    .filter((group) => group.items.length > 0);

  const outside = sorted.filter((item) => !assigned.has(item.id));
  if (outside.length > 0) {
    groups.push({
      id: "__outside__",
      title: t("timeline.outsideEras"),
      color: "#777780",
      startYear: 0,
      endYear: 0,
      items: outside,
    });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {groups.map((group) => (
        <section key={group.id} className="space-y-3">
          <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: group.color }} />
            <h3 className="ws-display text-lg font-semibold">{group.title}</h3>
            {group.id !== "__outside__" ? (
              <span className="text-xs tabular-nums text-[var(--text-faint)]">
                {formatWorldYear(group.startYear, locale, yearFormat)} – {formatWorldYear(group.endYear, locale, yearFormat)}
              </span>
            ) : null}
            <span className="ml-auto text-xs tabular-nums text-[var(--text-faint)]">{group.items.length}</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {group.items.map((item) => {
              const snap = item.mapSnapshotId ? snapById.get(item.mapSnapshotId) : undefined;
              const map = item.mapId ? mapById.get(item.mapId) : undefined;
              const imageSrc = item.previewImageDataUrl || snap?.previewDataUrl || null;
              const warzoneCount = snap
                ? Object.values(snap.provinces).filter((p) => p.status === "warzone" || p.status === "besieged").length
                : 0;
              const isSelected = selectedId === item.id;

              return (
                <article
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className={`group flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-[var(--surface-solid)] transition ${
                    isSelected ? "border-[var(--accent)] ring-2 ring-[var(--accent)]" : "border-[var(--border)]"
                  }`}
                >
                  <div className="relative w-full overflow-hidden bg-[var(--surface-muted)]" style={{ aspectRatio: "16 / 9" }}>
                    {imageSrc ? (
                      <img
                        src={imageSrc}
                        alt={item.title}
                        onClick={(event) => {
                          event.stopPropagation();
                          onPreviewLightbox(imageSrc, item.title);
                        }}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[var(--text-faint)]">
                        <MapIcon size={24} />
                        {item.source === "entry" ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onUploadPreview(item.id);
                            }}
                            className="ws-button-secondary inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-semibold"
                          >
                            <ImagePlus size={12} />
                            {t("timeline.addPreviewImage")}
                          </button>
                        ) : null}
                      </div>
                    )}
                    <span
                      className="absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                      style={{ background: "rgba(0,0,0,0.7)" }}
                    >
                      {formatWorldYear(item.startYear, locale, yearFormat)}
                      {item.endYear !== null ? ` – ${formatWorldYear(item.endYear, locale, yearFormat)}` : ""}
                    </span>
                    {warzoneCount > 0 ? (
                      <span
                        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-white"
                        style={{ background: "rgba(220,38,38,0.9)" }}
                      >
                        <Swords size={10} />
                        {t("map.warzonesCountLabel", { count: warzoneCount })}
                      </span>
                    ) : null}
                    {snap && map ? (
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-[var(--surface-solid)] px-2 py-0.5 text-xs font-semibold text-[var(--text)] shadow">
                        <MapIcon size={10} />
                        {map.name}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-1 flex-col p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
                        <h4 className="truncate text-sm font-bold text-[var(--text)]">{item.title}</h4>
                      </div>
                      <span className="shrink-0 text-xs text-[var(--text-faint)]">
                        {"★".repeat(item.importance)}
                      </span>
                    </div>

                    <p className="mt-1.5 line-clamp-2 flex-1 text-xs leading-5 text-[var(--text-muted)]">
                      {item.summary || t("timeline.noNote")}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                      {snap && item.mapId ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenMapSnapshot(item.mapId!, snap.id);
                          }}
                          className="ws-button-primary inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-semibold"
                        >
                          <ExternalLink size={11} />
                          {t("timeline.openSnapshotOnMap")}
                        </button>
                      ) : (
                        <span className="text-xs text-[var(--text-faint)]">
                          {t(`timeline.${item.certainty}`)}
                        </span>
                      )}

                      {item.source === "entry" ? (
                        <div className="flex items-center gap-1">
                          {imageSrc ? (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onUploadPreview(item.id);
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                              title={t("timeline.replacePreviewImage")}
                            >
                              <ImagePlus size={13} />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onEdit(item.id);
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                            title={t("common.edit")}
                          >
                            <Pencil size={13} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
