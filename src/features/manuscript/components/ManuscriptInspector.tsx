import { ArrowUpRight, CalendarDays, ExternalLink, Globe, Map as MapIcon, MapPin, Swords, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useI18n } from "../../../shared/i18n";
import type { Entry } from "../../entries/types";
import { useMapStore } from "../../map/stores/useMapStore";
import type { TimelineItem } from "../../timeline/types";
import type { WorldRecord } from "../../world/stores/useWorldRegistryStore";
import type { ManuscriptNode, ManuscriptNodeStatus } from "../types";
import { SelectMenu } from "../../../shared/components/SelectMenu";

type Props = {
  node: ManuscriptNode;
  entries: Entry[];
  timelineItems: TimelineItem[];
  worlds: WorldRecord[];
  inheritedWorldId?: string | null;
  onChange: (patch: Partial<Pick<ManuscriptNode, "status" | "worldId" | "povEntryId" | "characterEntryIds" | "locationEntryIds" | "timelineItemIds">>) => void;
};

/** 渲染带搜索过滤与勾选切换的关联条目/事件列表组件。 */
function ToggleList({
  values,
  selected,
  onChange,
  emptyLabel,
  filterPlaceholder,
  onOpen,
  openLabel,
}: {
  emptyLabel: string;
  filterPlaceholder: string;
  values: { id: string; label: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onOpen: (id: string) => void;
  openLabel: (title: string) => string;
}) {
  const [filter, setFilter] = useState("");
  if (!values.length) return <p className="mt-2 text-xs leading-5 text-[var(--text-faint)]">{emptyLabel}</p>;
  const term = filter.trim().toLowerCase();
  const visible = term ? values.filter((value) => value.label.toLowerCase().includes(term)) : values;
  const selectedItems = values.filter((value) => selected.includes(value.id));

  return (
    <div className="mt-2 space-y-2">
      {selectedItems.length ? (
        <div className="flex flex-wrap gap-1">
          {selectedItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpen(item.id)}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-strong)] transition hover:border-[var(--accent)]"
              aria-label={openLabel(item.label)}
              title={openLabel(item.label)}
            >
              <span className="truncate">{item.label}</span>
              <ArrowUpRight size={10} className="shrink-0" />
            </button>
          ))}
        </div>
      ) : null}
      {values.length > 4 ? (
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder={filterPlaceholder}
          aria-label={filterPlaceholder}
          className="ws-input h-8 w-full rounded-lg px-2.5 text-xs"
        />
      ) : null}
      <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
        {visible.map((value) => (
          <label key={value.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--text-muted)] hover:bg-[var(--surface-muted)]">
            <input
              type="checkbox"
              checked={selected.includes(value.id)}
              onChange={() => onChange(selected.includes(value.id) ? selected.filter((id) => id !== value.id) : [...selected, value.id])}
              className="accent-[var(--accent)]"
            />
            <span className="truncate">{value.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** 渲染手稿节点侧边检查器，管理节点绑定世界、状态、视角人物及关联设定/时间线条目。 */
export function ManuscriptInspector({ node, entries, timelineItems, worlds, inheritedWorldId, onChange }: Props) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const characters = entries.filter((entry) => entry.type === "Character").map((entry) => ({ id: entry.id, label: entry.title }));
  const locations = entries.filter((entry) => entry.type === "Location").map((entry) => ({ id: entry.id, label: entry.title }));
  const events = timelineItems.map((item) => ({ id: item.id, label: item.title || item.description }));
  const statuses: ManuscriptNodeStatus[] = ["idea", "outline", "draft", "revised", "final"];
  const povEntry = node.povEntryId ? characters.find((entry) => entry.id === node.povEntryId) : null;
  const maps = useMapStore((state) => state.maps);
  const generatedMaps = useMapStore((state) => state.generatedMaps);
  const snapshots = useMapStore((state) => state.snapshots);

  const boundMapContext = useMemo(() => {
    const linkedEvents = timelineItems.filter((item) => node.timelineItemIds.includes(item.id));
    const snapIds = linkedEvents.map((item) => item.mapSnapshotId).filter((id): id is string => Boolean(id));
    const activeSnap = snapIds.length ? snapshots.find((s) => s.id === snapIds[0]) ?? null : null;
    const activeEventWithPreview = linkedEvents.find((item) => Boolean(item.previewImageDataUrl)) ?? null;

    const mapRecord = activeSnap ? maps.find((m) => m.id === activeSnap.mapId) ?? null : null;
    const gen = activeSnap ? generatedMaps[activeSnap.mapId] ?? null : null;
    const stageStates = activeSnap?.states ?? gen?.baseStates ?? [];
    const stageProvinces = activeSnap?.provinces ?? gen?.baseProvinces ?? {};
    const stageWars = activeSnap?.wars ?? gen?.baseWars ?? [];
    const warzoneCount = Object.values(stageProvinces).filter(
      (p) => p.status === "warzone" || p.status === "besieged",
    ).length;

    const locationStatuses: Array<{
      mapId: string;
      provinceId: string;
      snapshotId: string | null;
      provinceName: string;
      ownerName: string | null;
      status: string;
      description: string;
    }> = [];

    if (node.locationEntryIds.length > 0) {
      const targetEntries = activeSnap && gen
        ? [[activeSnap.mapId, gen, activeSnap.id, stageStates, stageProvinces] as const]
        : Object.entries(generatedMaps).map(([mid, g]) => [mid, g, null, g.baseStates, g.baseProvinces] as const);

      for (const [mid, g, sid, sts, provs] of targetEntries) {
        for (const geom of g.provinces) {
          const st = provs[geom.id];
          if (!st) continue;
          if (st.linkedEntryIds.some((id) => node.locationEntryIds.includes(id))) {
            const owner = st.ownerStateId ? sts.find((s) => s.id === st.ownerStateId)?.name ?? null : null;
            locationStatuses.push({
              mapId: mid,
              provinceId: geom.id,
              snapshotId: sid,
              provinceName: st.name || geom.name,
              ownerName: owner,
              status: st.status,
              description: st.description,
            });
          }
        }
      }
    }

    return {
      snapshot: activeSnap,
      mapName: mapRecord?.name ?? "",
      previewSrc: activeSnap?.previewDataUrl ?? activeEventWithPreview?.previewImageDataUrl ?? null,
      activeWarsCount: stageWars.filter((w) => w.active).length,
      warzoneCount,
      locationStatuses,
    };
  }, [generatedMaps, maps, node.locationEntryIds, node.timelineItemIds, snapshots, timelineItems]);
  const inheritedWorld = inheritedWorldId && !node.worldId ? worlds.find((item) => item.id === inheritedWorldId) : null;
  const unsetWorldLabel = inheritedWorld
    ? t("manuscript.worldInherited", { name: inheritedWorld.name })
    : t("manuscript.worldFollowCurrent");

  return (
    <aside className="p-4">
      <p className="ws-eyebrow">{t("manuscript.inspector")}</p>
      <div className="mt-4 block text-xs font-semibold text-[var(--text-faint)]">
        <span className="inline-flex items-center gap-1.5">
          <Globe size={12} aria-hidden="true" />
          {t("manuscript.boundWorld")}
        </span>
        <SelectMenu
          value={node.worldId ?? ""}
          onChange={(worldId) => onChange({ worldId: worldId || null })}
          ariaLabel={t("manuscript.boundWorld")}
          options={[
            { value: "", label: unsetWorldLabel },
            ...worlds.map((world) => ({ value: world.id, label: world.name })),
          ]}
          className="mt-2 h-10 w-full"
        />
        <p className="mt-1.5 text-[11px] font-normal leading-4 text-[var(--text-faint)]">
          {t("manuscript.boundWorldHint")}
        </p>
      </div>
      {node.kind === "volume" ? null : (
        <>
      <label className="mt-4 block text-xs font-semibold text-[var(--text-faint)]">
        {t("manuscript.status")}
        <SelectMenu
          value={node.status}
          onChange={(status) => onChange({ status: status as ManuscriptNodeStatus })}
          ariaLabel={t("manuscript.status")}
          options={statuses.map((status) => ({ value: status, label: t(`manuscript.status.${status}`) }))}
          className="mt-2 h-10 w-full"
        />
      </label>
      <div className="mt-4 block text-xs font-semibold text-[var(--text-faint)]">
        <div className="flex items-center justify-between">
          <span>{t("manuscript.pov")}</span>
          {povEntry ? (
            <button
              type="button"
              onClick={() => navigate(`/entries/${povEntry.id}`)}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
              aria-label={t("manuscript.openLinked", { title: povEntry.label })}
            >
              <span>{povEntry.label}</span>
              <ArrowUpRight size={11} />
            </button>
          ) : null}
        </div>
        <SelectMenu
          value={node.povEntryId ?? ""}
          onChange={(povEntryId) => onChange({ povEntryId: povEntryId || null })}
          ariaLabel={t("manuscript.pov")}
          options={[{ value: "", label: t("manuscript.none") }, ...characters.map((entry) => ({ value: entry.id, label: entry.label }))]}
          className="mt-2 h-10 w-full"
        />
      </div>
      <details className="mt-4 border-t border-[var(--border)] pt-3" open>
        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold">
          <Users size={14} />{t("manuscript.characters")}
          <span className="ml-auto text-[var(--text-faint)]">{node.characterEntryIds.length}</span>
        </summary>
        <ToggleList
          emptyLabel={t("manuscript.emptyCharacters")}
          filterPlaceholder={t("manuscript.searchLinks")}
          values={characters}
          selected={node.characterEntryIds}
          onChange={(characterEntryIds) => onChange({ characterEntryIds })}
          onOpen={(id) => navigate(`/entries/${id}`)}
          openLabel={(title) => t("manuscript.openLinked", { title })}
        />
      </details>
      <details className="mt-3 border-t border-[var(--border)] pt-3">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold">
          <MapPin size={14} />{t("manuscript.locations")}
          <span className="ml-auto text-[var(--text-faint)]">{node.locationEntryIds.length}</span>
        </summary>
        <ToggleList
          emptyLabel={t("manuscript.emptyLocations")}
          filterPlaceholder={t("manuscript.searchLinks")}
          values={locations}
          selected={node.locationEntryIds}
          onChange={(locationEntryIds) => onChange({ locationEntryIds })}
          onOpen={(id) => navigate(`/entries/${id}`)}
          openLabel={(title) => t("manuscript.openLinked", { title })}
        />
      </details>
      <details className="mt-3 border-t border-[var(--border)] pt-3">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold">
          <CalendarDays size={14} />{t("manuscript.timelineLinks")}
          <span className="ml-auto text-[var(--text-faint)]">{node.timelineItemIds.length}</span>
        </summary>
        <ToggleList
          emptyLabel={t("manuscript.emptyEvents")}
          filterPlaceholder={t("manuscript.searchLinks")}
          values={events}
          selected={node.timelineItemIds}
          onChange={(timelineItemIds) => onChange({ timelineItemIds })}
          onOpen={(id) => navigate(`/timeline?item=${encodeURIComponent(id)}`)}
          openLabel={(title) => t("manuscript.openLinked", { title })}
        />
      </details>

      {(boundMapContext.snapshot || boundMapContext.previewSrc || boundMapContext.locationStatuses.length > 0) ? (
        <details className="mt-3 border-t border-[var(--border)] pt-3" open>
          <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold">
            <MapIcon size={14} />{t("manuscript.mapSituation")}
            {boundMapContext.warzoneCount > 0 ? (
              <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-bold text-red-500">
                <Swords size={10} />
                {boundMapContext.warzoneCount}
              </span>
            ) : null}
          </summary>
          <div className="mt-2.5 space-y-2">
            {boundMapContext.previewSrc ? (
              <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]">
                <img
                  src={boundMapContext.previewSrc}
                  alt={boundMapContext.snapshot?.title ?? node.title}
                  style={{ aspectRatio: "16 / 9" }}
                  className="w-full object-cover"
                />
                {boundMapContext.snapshot ? (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
                    <span className="min-w-0 truncate font-semibold text-[var(--text)]">
                      {boundMapContext.mapName ? `${boundMapContext.mapName} · ` : ""}
                      {boundMapContext.snapshot.title}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/map?map=${encodeURIComponent(boundMapContext.snapshot!.mapId)}&snapshot=${encodeURIComponent(boundMapContext.snapshot!.id)}`,
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--accent-strong)] hover:underline"
                    >
                      <ExternalLink size={11} />
                      {t("common.open")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
            {boundMapContext.locationStatuses.map((loc) => (
              <button
                key={`${loc.mapId}:${loc.provinceId}`}
                type="button"
                onClick={() =>
                  navigate(
                    `/map?map=${encodeURIComponent(loc.mapId)}&province=${encodeURIComponent(loc.provinceId)}${loc.snapshotId ? `&snapshot=${encodeURIComponent(loc.snapshotId)}` : ""}`,
                  )
                }
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-2.5 text-left text-xs transition hover:border-[var(--accent)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-[var(--text)]">{loc.provinceName}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${loc.status === "warzone" || loc.status === "besieged" ? "bg-red-500/10 text-red-500" : "bg-[var(--surface-solid)] text-[var(--text-muted)]"}`}>
                    {t(`map.status.${loc.status}`)}
                  </span>
                </div>
                {loc.ownerName ? (
                  <p className="mt-0.5 text-xs text-[var(--text-faint)]">{loc.ownerName}</p>
                ) : null}
                {loc.description ? (
                  <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">{loc.description}</p>
                ) : null}
              </button>
            ))}
          </div>
        </details>
      ) : null}
        </>
      )}
    </aside>
  );
}
