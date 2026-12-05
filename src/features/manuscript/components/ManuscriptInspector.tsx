import { ArrowUpRight, CalendarDays, MapPin, Users } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useI18n } from "../../../shared/i18n";
import type { Entry } from "../../entries/types";
import type { TimelineItem } from "../../timeline/types";
import type { ManuscriptNode, ManuscriptNodeStatus } from "../types";
import { SelectMenu } from "../../../shared/components/SelectMenu";

type Props = {
  node: ManuscriptNode;
  entries: Entry[];
  timelineItems: TimelineItem[];
  onChange: (patch: Partial<Pick<ManuscriptNode, "status" | "povEntryId" | "characterEntryIds" | "locationEntryIds" | "timelineItemIds">>) => void;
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

/** 渲染手稿节点侧边检查器，管理节点状态、视角人物及关联设定/时间线条目。 */
export function ManuscriptInspector({ node, entries, timelineItems, onChange }: Props) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const characters = entries.filter((entry) => entry.type === "Character").map((entry) => ({ id: entry.id, label: entry.title }));
  const locations = entries.filter((entry) => entry.type === "Location").map((entry) => ({ id: entry.id, label: entry.title }));
  const events = timelineItems.map((item) => ({ id: item.id, label: item.title || item.description }));
  const statuses: ManuscriptNodeStatus[] = ["idea", "outline", "draft", "revised", "final"];
  const povEntry = node.povEntryId ? characters.find((entry) => entry.id === node.povEntryId) : null;

  if (node.kind === "volume") return null;
  return (
    <aside className="p-4">
      <p className="ws-eyebrow">{t("manuscript.inspector")}</p>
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
    </aside>
  );
}
