import { CalendarClock, Camera, ChevronLeft, ChevronRight, ExternalLink, GitBranch, Plus, Swords, Trash2, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { SelectMenu } from "../../../shared/components/SelectMenu";
import { useI18n } from "../../../shared/i18n";
import { formatWorldYear } from "../../timeline/timelineModel";
import { useTimelineStore } from "../../timeline/stores/useTimelineStore";
import { useMapStore } from "../stores/useMapStore";
import type { MapHistoricalSnapshot, ProvinceStageState } from "../types";

/**
 * 地图底部停靠的历史快照时间轴条：
 * - 支持在「基础版图」与多个按年份排列的历史事件快照间一键切换；
 * - 支持新建快照并同步绑定/创建对应的时间轴事件（含自动渲染的缩略图预览）。
 */
export function MapSnapshotBar({
  activeSnapshotId,
  snapshots,
  baseProvinces,
  hasWarzones,
  onSelectSnapshot,
  onCreateSnapshot,
  onRefreshPreview,
}: {
  mapId?: string;
  activeSnapshotId: string | null;
  snapshots: MapHistoricalSnapshot[];
  baseProvinces?: Record<string, ProvinceStageState>;
  hasWarzones: boolean;
  onSelectSnapshot: (snapshotId: string | null) => void;
  onCreateSnapshot: (input: {
    title: string;
    year: number;
    summary: string;
    laneId: string;
    existingTimelineItemId: string;
  }) => void;
  onRefreshPreview: (snapshotId: string) => void;
}) {
  const { locale, t } = useI18n();
  const navigate = useNavigate();
  const deleteSnapshot = useMapStore((s) => s.deleteSnapshot);
  const timelineItems = useTimelineStore((s) => s.items);
  const timelineLanes = useTimelineStore((s) => s.lanes);
  const yearFormat = useTimelineStore((s) => s.yearFormat);
  const updateTimelineItem = useTimelineStore((s) => s.updateItem);

  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("1");
  const [summary, setSummary] = useState("");
  const [laneId, setLaneId] = useState(() => (hasWarzones ? "Conflict" : timelineLanes[0]?.id ?? "Other"));
  const [bindItemId, setBindItemId] = useState("");

  const sortedSnapshots = useMemo(
    () => [...snapshots].sort((a, b) => a.year - b.year || a.updatedAt.localeCompare(b.updatedAt)),
    [snapshots],
  );
  const activeSnapshot = sortedSnapshots.find((s) => s.id === activeSnapshotId) ?? null;

  const stageIds = useMemo<(string | null)[]>(
    () => [null, ...sortedSnapshots.map((s) => s.id)],
    [sortedSnapshots],
  );
  const currentStageIdx = Math.max(0, stageIds.indexOf(activeSnapshot ? activeSnapshot.id : null));
  const hasPrevStage = currentStageIdx > 0;
  const hasNextStage = currentStageIdx < stageIds.length - 1;

  const diffCountBySnapshotId = useMemo(() => {
    const map = new Map<string, number>();
    let prevProvinces = baseProvinces ?? null;
    for (const snap of sortedSnapshots) {
      let changed = 0;
      if (prevProvinces) {
        for (const [provId, st] of Object.entries(snap.provinces)) {
          if (prevProvinces[provId] && prevProvinces[provId].ownerStateId !== st.ownerStateId) {
            changed += 1;
          }
        }
      }
      map.set(snap.id, changed);
      prevProvinces = snap.provinces;
    }
    return map;
  }, [baseProvinces, sortedSnapshots]);
  const activeDiffCount = activeSnapshot ? (diffCountBySnapshotId.get(activeSnapshot.id) ?? 0) : 0;

  /** 提交新建历史快照及时间轴绑定表单。 */
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsedYear = Number(year);
    if (!Number.isFinite(parsedYear)) return;
    const resolvedTitle = title.trim() || t("map.defaultSnapshotTitle", { year: parsedYear });
    onCreateSnapshot({
      title: resolvedTitle,
      year: parsedYear,
      summary: summary.trim(),
      laneId: hasWarzones && laneId === (timelineLanes[0]?.id ?? "Other") ? "Conflict" : laneId,
      existingTimelineItemId: bindItemId,
    });
    setCreating(false);
    setTitle("");
    setSummary("");
    setBindItemId("");
  }

  /** 删除当前激活的历史快照并解除关联时间轴条目的地图绑定。 */
  function handleDeleteSnapshot(snapshot: MapHistoricalSnapshot) {
    if (snapshot.timelineItemId) {
      updateTimelineItem(snapshot.timelineItemId, {
        mapId: null,
        mapSnapshotId: null,
      });
    }
    deleteSnapshot(snapshot.id);
  }

  return (
    <div className="ws-compact-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarClock size={15} className="text-[var(--accent)]" />
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
            {t("map.snapshotBarTitle")}
          </span>
          {sortedSnapshots.length > 0 ? (
            <div className="inline-flex items-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-solid)]">
              <button
                type="button"
                disabled={!hasPrevStage}
                onClick={() => onSelectSnapshot(stageIds[currentStageIdx - 1] ?? null)}
                aria-label={t("map.snapshotPrev")}
                title={t("map.snapshotPrev")}
                className="flex h-7 w-7 items-center justify-center text-[var(--text-muted)] transition hover:bg-[var(--surface-muted)] disabled:opacity-35"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                disabled={!hasNextStage}
                onClick={() => onSelectSnapshot(stageIds[currentStageIdx + 1] ?? null)}
                aria-label={t("map.snapshotNext")}
                title={t("map.snapshotNext")}
                className="flex h-7 w-7 items-center justify-center border-l border-[var(--border)] text-[var(--text-muted)] transition hover:bg-[var(--surface-muted)] disabled:opacity-35"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          ) : null}
          <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--text-muted)]">
            {activeSnapshot
              ? `${formatWorldYear(activeSnapshot.year, locale, yearFormat)} · ${activeSnapshot.title}`
              : t("map.baseStageLabel")}
          </span>
          {activeDiffCount > 0 ? (
            <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-strong)]">
              {t("map.snapshotChangedProvinces", { count: activeDiffCount })}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeSnapshot ? (
            <>
              <button
                type="button"
                onClick={() => onRefreshPreview(activeSnapshot.id)}
                className="ws-button-secondary inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
                title={t("map.refreshSnapshotPreview")}
              >
                <Camera size={13} />
                {t("map.refreshSnapshotPreview")}
              </button>
              {activeSnapshot.timelineItemId ? (
                <button
                  type="button"
                  onClick={() => navigate(`/timeline?item=${activeSnapshot.timelineItemId}`)}
                  className="ws-button-secondary inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
                >
                  <ExternalLink size={13} />
                  {t("map.openInTimeline")}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => navigate(`/graph?year=${encodeURIComponent(String(activeSnapshot.year))}`)}
                className="ws-button-secondary inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
              >
                <GitBranch size={13} />
                {t("map.openYearGraph")}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSnapshot(activeSnapshot)}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-red-500/10 px-2.5 text-xs font-semibold text-red-500"
                title={t("common.delete")}
              >
                <Trash2 size={13} />
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setLaneId(hasWarzones && timelineLanes.some((l) => l.id === "Conflict") ? "Conflict" : (timelineLanes[0]?.id ?? "Other"));
              setCreating((prev) => !prev);
            }}
            className="ws-button-primary inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
          >
            {creating ? <X size={13} /> : <Plus size={13} />}
            {creating ? t("common.cancel") : t("map.captureSnapshot")}
          </button>
        </div>
      </div>

      {/* 横向历史快照轨道 */}
      <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => onSelectSnapshot(null)}
          aria-pressed={activeSnapshotId === null}
          className={`shrink-0 rounded-xl border px-3 py-2 text-left text-xs transition ${
            activeSnapshotId === null
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
              : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          <span className="block text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
            {t("map.baseStageEyebrow")}
          </span>
          <span className="mt-0.5 block font-semibold">{t("map.baseStageLabel")}</span>
        </button>

        {sortedSnapshots.map((snap) => {
          const isCurrent = snap.id === activeSnapshotId;
          const warCount = Object.values(snap.provinces).filter(
            (p) => p.status === "warzone" || p.status === "besieged",
          ).length;
          const diffCount = diffCountBySnapshotId.get(snap.id) ?? 0;
          return (
            <button
              key={snap.id}
              type="button"
              onClick={() => onSelectSnapshot(snap.id)}
              aria-pressed={isCurrent}
              className={`flex shrink-0 items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-left text-xs transition ${
                isCurrent
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)] shadow-sm"
                  : "border-[var(--border)] bg-[var(--surface-solid)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              }`}
            >
              {snap.previewDataUrl ? (
                <img
                  src={snap.previewDataUrl}
                  alt={snap.title}
                  className="h-9 w-16 shrink-0 rounded-lg border border-[var(--border)] object-cover"
                />
              ) : null}
              <div className="min-w-0" style={{ maxWidth: "11rem" }}>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-faint)]">
                  <span>{formatWorldYear(snap.year, locale, yearFormat)}</span>
                  {warCount > 0 ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-red-500/10 px-1.5 text-xs font-bold text-red-500">
                      <Swords size={9} />
                      {warCount}
                    </span>
                  ) : null}
                  {diffCount > 0 ? (
                    <span
                      className="rounded-full bg-[var(--surface-muted)] px-1.5 text-[10px] font-bold text-[var(--accent-strong)]"
                      title={t("map.snapshotChangedProvinces", { count: diffCount })}
                    >
                      Δ{diffCount}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate font-semibold text-[var(--text)]">{snap.title}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* 新建并绑定时间轴事件表单 */}
      {creating ? (
        <form
          onSubmit={handleSubmit}
          className="mt-3 grid gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] p-3 sm:grid-cols-4"
        >
          <label className="block text-xs text-[var(--text-faint)] sm:col-span-2">
            {t("map.snapshotTitleLabel")}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("map.snapshotTitlePlaceholder")}
              className="ws-input mt-1 h-9 w-full rounded-lg px-2.5 text-xs"
            />
          </label>
          <label className="block text-xs text-[var(--text-faint)]">
            {t("map.snapshotYearLabel")}
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="ws-input mt-1 h-9 w-full rounded-lg px-2.5 text-xs"
              required
            />
          </label>
          <div className="text-xs text-[var(--text-faint)]">
            {t("timeline.threads")}
            <SelectMenu
              value={laneId}
              onChange={setLaneId}
              ariaLabel={t("timeline.threads")}
              className="mt-1 h-9 w-full"
              buttonClassName="rounded-lg px-2 text-xs"
              options={timelineLanes.map((lane) => ({
                value: lane.id,
                label:
                  lane.id === lane.name &&
                  ["Politics & Power", "Conflict", "Culture & Faith", "Exploration", "Catastrophe", "Lives", "Other"].includes(lane.id)
                    ? t(`timeline.category.${lane.id}`)
                    : lane.name,
              }))}
            />
          </div>
          <div className="text-xs text-[var(--text-faint)] sm:col-span-2">
            {t("map.bindExistingTimelineLabel")}
            <SelectMenu
              value={bindItemId}
              onChange={(val) => {
                setBindItemId(val);
                const found = timelineItems.find((item) => item.id === val);
                if (found) {
                  if (!title.trim()) setTitle(found.title);
                  setYear(String(found.startYear));
                }
              }}
              ariaLabel={t("map.bindExistingTimelineLabel")}
              className="mt-1 h-9 w-full"
              buttonClassName="rounded-lg px-2 text-xs"
              options={[
                { value: "", label: t("map.createNewTimelineEvent") },
                ...timelineItems.map((item) => ({
                  value: item.id,
                  label: `${formatWorldYear(item.startYear, locale, yearFormat)} · ${item.title}`,
                })),
              ]}
            />
          </div>
          <label className="block text-xs text-[var(--text-faint)] sm:col-span-2">
            {t("map.snapshotSummaryLabel")}
            <div className="mt-1 flex gap-2">
              <input
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder={t("map.snapshotSummaryPlaceholder")}
                className="ws-input h-9 min-w-0 flex-1 rounded-lg px-2.5 text-xs"
              />
              <button
                type="submit"
                className="ws-button-primary h-9 shrink-0 rounded-lg px-4 text-xs font-semibold"
              >
                {t("map.saveSnapshotBtn")}
              </button>
            </div>
          </label>
        </form>
      ) : null}
    </div>
  );
}
