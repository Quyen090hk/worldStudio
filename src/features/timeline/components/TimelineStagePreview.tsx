import { ChevronLeft, ChevronRight, ExternalLink, Map as MapIcon, Pause, Play, Swords, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../shared/i18n";
import { formatWorldYear, type ResolvedTimelineItem } from "../timelineModel";
import type { WorldYearFormat } from "../types";
import type { MapHistoricalSnapshot, WorldMap } from "../../map/types";

/**
 * 编年轴底部/浮动历史快照演进预览台：
 * 按时间顺序串联所有带有预览图或绑定地图快照的历史节点，支持步进或自动轮播，一键直达地图编辑器。
 */
export function TimelineStagePreview({
  items,
  selectedId,
  yearFormat,
  maps,
  snapshots,
  onSelectItem,
  onOpenMapSnapshot,
  onClose,
}: {
  items: ResolvedTimelineItem[];
  selectedId: string | null;
  yearFormat: WorldYearFormat;
  maps: WorldMap[];
  snapshots: MapHistoricalSnapshot[];
  onSelectItem: (item: ResolvedTimelineItem) => void;
  onOpenMapSnapshot: (mapId: string, snapshotId: string) => void;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const [playing, setPlaying] = useState(false);

  const mapById = useMemo(() => new Map(maps.map((m) => [m.id, m])), [maps]);
  const snapById = useMemo(() => new Map(snapshots.map((s) => [s.id, s])), [snapshots]);

  const visualItems = useMemo(
    () =>
      [...items]
        .filter((item) => {
          const snap = item.mapSnapshotId ? snapById.get(item.mapSnapshotId) : undefined;
          return Boolean(item.previewImageDataUrl || snap?.previewDataUrl || snap);
        })
        .sort((a, b) => a.startYear - b.startYear),
    [items, snapById],
  );

  const activeIndex = useMemo(() => {
    if (visualItems.length === 0) return -1;
    const idx = visualItems.findIndex((i) => i.id === selectedId);
    return idx >= 0 ? idx : 0;
  }, [selectedId, visualItems]);

  useEffect(() => {
    if (!playing || visualItems.length <= 1) return;
    const timer = window.setInterval(() => {
      const nextIdx = (Math.max(0, activeIndex) + 1) % visualItems.length;
      onSelectItem(visualItems[nextIdx]);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [activeIndex, onSelectItem, playing, visualItems]);

  if (visualItems.length === 0) {
    return (
      <div className="ws-compact-surface flex items-center justify-between gap-3 p-3 text-xs text-[var(--text-muted)]">
        <span className="flex items-center gap-2">
          <MapIcon size={15} className="text-[var(--text-faint)]" />
          {t("timeline.stagePreviewEmpty")}
        </span>
        <button type="button" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--surface-muted)]">
          <X size={14} />
        </button>
      </div>
    );
  }

  const current = visualItems[activeIndex];
  const snap = current.mapSnapshotId ? snapById.get(current.mapSnapshotId) : undefined;
  const map = current.mapId ? mapById.get(current.mapId) : undefined;
  const previewSrc = current.previewImageDataUrl || snap?.previewDataUrl || null;
  const warzoneCount = snap
    ? Object.values(snap.provinces).filter((p) => p.status === "warzone" || p.status === "besieged").length
    : 0;

  return (
    <div className="ws-compact-surface flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
      <div className="relative w-full shrink-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] sm:w-52" style={{ aspectRatio: "16 / 9" }}>
        {previewSrc ? (
          <img src={previewSrc} alt={current.title} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[var(--text-faint)]">
            <MapIcon size={24} />
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-full px-2 py-0.5 text-xs font-semibold text-white" style={{ background: "rgba(0,0,0,0.7)" }}>
          {activeIndex + 1} / {visualItems.length}
        </span>
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent-strong)]">
            {formatWorldYear(current.startYear, locale, yearFormat)}
          </span>
          <h3 className="truncate text-sm font-bold text-[var(--text)]">{current.title}</h3>
          {warzoneCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-bold text-red-500">
              <Swords size={10} />
              {t("map.warzonesCountLabel", { count: warzoneCount })}
            </span>
          ) : null}
          {map ? (
            <span className="text-xs text-[var(--text-faint)]">· {map.name}</span>
          ) : null}
        </div>
        <p className="line-clamp-2 text-xs leading-5 text-[var(--text-muted)]">
          {current.summary || t("timeline.noNote")}
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="inline-flex items-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-muted)]">
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                const prevIdx = (activeIndex - 1 + visualItems.length) % visualItems.length;
                onSelectItem(visualItems[prevIdx]);
              }}
              className="flex h-8 w-8 items-center justify-center hover:bg-[var(--surface-solid)]"
              aria-label={t("timeline.prevSnapshot")}
              title={t("timeline.prevSnapshot")}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="flex h-8 items-center gap-1 border-x border-[var(--border)] px-3 text-xs font-semibold hover:bg-[var(--surface-solid)]"
            >
              {playing ? <Pause size={12} /> : <Play size={12} />}
              {playing ? t("timeline.pausePlay") : t("timeline.autoPlay")}
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                const nextIdx = (activeIndex + 1) % visualItems.length;
                onSelectItem(visualItems[nextIdx]);
              }}
              className="flex h-8 w-8 items-center justify-center hover:bg-[var(--surface-solid)]"
              aria-label={t("timeline.nextSnapshot")}
              title={t("timeline.nextSnapshot")}
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {snap && current.mapId ? (
            <button
              type="button"
              onClick={() => onOpenMapSnapshot(current.mapId!, snap.id)}
              className="ws-button-primary inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
            >
              <ExternalLink size={12} />
              {t("timeline.openSnapshotOnMap")}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            className="ml-auto flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-muted)]"
            aria-label={t("common.close")}
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
