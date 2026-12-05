import { Focus, Pencil, Trash2, X } from "lucide-react";

import { useI18n } from "../../../shared/i18n";
import { formatWorldYear, type ResolvedTimelineItem } from "../timelineModel";
import type { WorldYearFormat } from "../types";

type RelationshipSummary = {
  id: string;
  sourceEntryId: string;
  targetEntryId: string;
  type: string;
  inverseLabel: string;
};

/** 时间线事件详情侧边栏组件，展示时间、重要度、确定性、关联关系及操作入口。 */
export function TimelineDetails({
  item,
  yearFormat,
  laneName,
  relationships,
  editItem,
  deleteItem,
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
  close: () => void;
  openEntry: () => void;
  openGraph: () => void;
}) {
  const { locale, t } = useI18n();
  const related = item.focusEntryId
    ? relationships.filter(
        (relationship) =>
          relationship.sourceEntryId === item.focusEntryId ||
          relationship.targetEntryId === item.focusEntryId,
      )
    : [];

  return (
    <aside className="ws-panel-enter-right absolute bottom-3 left-3 right-3 top-3 z-40 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] p-4 shadow-2xl sm:left-auto sm:w-80">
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
