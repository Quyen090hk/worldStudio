import { BookPlus, ChevronRight, FileText, Flag, Focus, Link2, MapPin, Plus, ShieldAlert, Swords, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SelectMenu } from "../../../shared/components/SelectMenu";
import { useI18n } from "../../../shared/i18n";
import { useUndoStore } from "../../../shared/undo/useUndoStore";
import { useEntryStore } from "../../entries/stores/useEntryStore";
import { useRelationshipStore } from "../../graph/stores/useRelationshipStore";
import { useManuscriptStore } from "../../manuscript/stores/useManuscriptStore";
import { NFW_STATE_PALETTE_HEXES } from "../generator/politics";
import { cloneStageBundle, useMapStore } from "../stores/useMapStore";
import type {
  GeneratedMapData,
  MapStateRecord,
  MapWarRecord,
  ProvinceStageState,
  ProvinceStatus,
} from "../types";

const PROVINCE_STATUSES: ProvinceStatus[] = [
  "peace",
  "warzone",
  "occupied",
  "besieged",
  "rebellion",
  "treaty",
  "devastated",
];

/**
 * 交互式省份与外交战争检查器侧栏：
 * - 支持编写当前历史阶段下该省份的描述、重命名省份/首府、调整归属与交战方、关联或一键新建设定词条；
 * - 支持在「国家与战争」标签页创建国家、绑定组织词条、宣告两国战争（主动高亮边境交战区并可选同步至关系网）或结束战争。
 */
export function ProvinceEditorPanel({
  mapId,
  generated,
  states,
  provinces,
  wars,
  selectedProvinceId,
  editMode,
  activeSnapshotId,
  activeSnapshotYear,
  activeSnapshotTimelineItemId,
  autoMarkWarzoneOnOwnerChange,
  onToggleAutoMarkWarzone,
  onSelectProvince,
  onFocusProvince,
  onStageChanged,
}: {
  mapId: string;
  generated: GeneratedMapData;
  states: MapStateRecord[];
  provinces: Record<string, ProvinceStageState>;
  wars: MapWarRecord[];
  selectedProvinceId: string | null;
  editMode: boolean;
  activeSnapshotId?: string | null;
  activeSnapshotYear?: number | null;
  activeSnapshotTimelineItemId?: string | null;
  autoMarkWarzoneOnOwnerChange: boolean;
  onToggleAutoMarkWarzone: (next: boolean) => void;
  onSelectProvince: (id: string) => void;
  onFocusProvince?: (id: string) => void;
  onStageChanged: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const entries = useEntryStore((state) => state.entries);
  const createEntry = useEntryStore((state) => state.createEntry);
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const manuscriptNodes = useManuscriptStore((state) => state.nodes);
  const activeManuscriptId = useManuscriptStore((state) => state.activeManuscriptId);
  const createManuscriptNode = useManuscriptStore((state) => state.createNode);
  const updateManuscriptNode = useManuscriptStore((state) => state.updateNode);
  const [tab, setTab] = useState<"province" | "wars">("province");
  const [newStateName, setNewStateName] = useState("");
  const [newStateColor, setNewStateColor] = useState<string>(NFW_STATE_PALETTE_HEXES[0]);
  const [attackerId, setAttackerId] = useState(states[0]?.id ?? "");
  const [defenderId, setDefenderId] = useState(states[1]?.id ?? "");
  const [warName, setWarName] = useState("");
  const [syncWarToGraph, setSyncWarToGraph] = useState(true);
  const [warMessage, setWarMessage] = useState("");

  const geom = selectedProvinceId
    ? generated.provinces.find((p) => p.id === selectedProvinceId) ?? null
    : null;
  const stage = geom ? provinces[geom.id] ?? null : null;

  const targetManuscriptId =
    (activeManuscriptId && manuscripts.some((m) => m.id === activeManuscriptId) ? activeManuscriptId : manuscripts[0]?.id) ?? null;

  const linkedScenes = useMemo(() => {
    if (!stage) return [];
    const locSet = new Set(stage.linkedEntryIds);
    return manuscriptNodes.filter((node) => {
      if (node.kind === "volume") return false;
      const matchesLocation = node.locationEntryIds.some((id) => locSet.has(id));
      const matchesTimeline = Boolean(
        activeSnapshotTimelineItemId && node.timelineItemIds.includes(activeSnapshotTimelineItemId),
      );
      return matchesLocation || matchesTimeline;
    });
  }, [activeSnapshotTimelineItemId, manuscriptNodes, stage]);

  const attackerState = states.find((s) => s.id === attackerId) ?? null;
  const defenderState = states.find((s) => s.id === defenderId) ?? null;
  const bothStatesHaveEntries = Boolean(attackerState?.linkedEntryId && defenderState?.linkedEntryId);

  /** 记录当前阶段状态副本以支持一次撤销还原。 */
  function captureUndo(label: string) {
    const prevBundle = cloneStageBundle({ states, provinces, wars });
    const targetSnapshotId = activeSnapshotId ?? null;
    return () => {
      useUndoStore.getState().show(label, () => {
        useMapStore.getState().replaceStageBundle(mapId, targetSnapshotId, prevBundle);
        onStageChanged();
      });
    };
  }

  /** 更新当前省份阶段信息并在变更归属或状态时提供撤销，随后同步快照缩略图。 */
  function updateProvince(patch: Partial<ProvinceStageState>) {
    if (!geom) return;
    const shouldOfferUndo =
      patch.ownerStateId !== undefined ||
      patch.status !== undefined ||
      patch.contestedWithStateId !== undefined;
    const commitUndo = shouldOfferUndo ? captureUndo(stage?.name || geom.name) : null;
    useMapStore.getState().updateStageProvince(mapId, geom.id, patch, { autoMarkWarzoneOnOwnerChange });
    commitUndo?.();
    onStageChanged();
  }

  /** 切换关联的世界设定词条。 */
  function toggleEntry(entryId: string) {
    if (!stage) return;
    const exists = stage.linkedEntryIds.includes(entryId);
    updateProvince({
      linkedEntryIds: exists
        ? stage.linkedEntryIds.filter((id) => id !== entryId)
        : [...stage.linkedEntryIds, entryId],
    });
  }

  /** 从当前选中的地图区块一键创建同名地点词条并关联到本区块。 */
  function handleCreateLocationEntryForProvince() {
    if (!geom || !stage) return;
    const title = (stage.name || geom.name).trim();
    const summaryText = stage.description.trim()
      || `${t("map.capitalLabel")}: ${stage.capitalName || geom.capitalName}`;
    const entryId = createEntry({
      title,
      type: "Location",
      summary: summaryText,
      content: stage.description.trim() ? `<p>${stage.description.trim()}</p>` : "",
      tags: [t(`map.terrain.${geom.terrain}`)],
    });
    if (!stage.linkedEntryIds.includes(entryId)) {
      updateProvince({ linkedEntryIds: [...stage.linkedEntryIds, entryId] });
    }
  }

  /** 为当前省份直接新建一个绑定该地点与当前快照年代事件的手稿章节并跳转。 */
  function handleCreateSceneInProvince() {
    if (!geom || !stage || !targetManuscriptId) return;
    let locEntryId = stage.linkedEntryIds.find((id) => entries.some((e) => e.id === id && e.type === "Location")) ?? null;
    if (!locEntryId) {
      const title = (stage.name || geom.name).trim();
      const summaryText = stage.description.trim()
        || `${t("map.capitalLabel")}: ${stage.capitalName || geom.capitalName}`;
      locEntryId = createEntry({
        title,
        type: "Location",
        summary: summaryText,
        content: stage.description.trim() ? `<p>${stage.description.trim()}</p>` : "",
        tags: [t(`map.terrain.${geom.terrain}`)],
      });
      updateProvince({ linkedEntryIds: [...stage.linkedEntryIds, locEntryId] });
    }
    const sceneTitle = (stage.name || geom.name).trim() || t("map.provinceEyebrow");
    const newNodeId = createManuscriptNode(targetManuscriptId, null, "chapter", sceneTitle);
    updateManuscriptNode(newNodeId, {
      synopsis: stage.description.trim(),
      locationEntryIds: [locEntryId],
      ...(activeSnapshotTimelineItemId ? { timelineItemIds: [activeSnapshotTimelineItemId] } : {}),
    });
    navigate(`/manuscript?node=${encodeURIComponent(newNodeId)}`);
  }

  /** 为指定国家创建或关联同名组织词条。 */
  function handleCreateOrgEntryForState(stateRecord: MapStateRecord) {
    const entryId = createEntry({
      title: stateRecord.name,
      type: "Organization",
      summary: stateRecord.description.trim() || t("map.statesListTitle"),
      content: stateRecord.description.trim() ? `<p>${stateRecord.description.trim()}</p>` : "",
      tags: [],
    });
    useMapStore.getState().upsertStageState(mapId, { ...stateRecord, linkedEntryId: entryId });
    onStageChanged();
  }

  /** 创建新国家并可选将其加入国家表。 */
  function handleCreateState() {
    const trimmed = newStateName.trim();
    if (!trimmed) return;
    useMapStore.getState().upsertStageState(mapId, {
      name: trimmed,
      color: newStateColor,
      capitalProvinceId: geom?.id ?? null,
      description: "",
      linkedEntryId: null,
    });
    setNewStateName("");
    onStageChanged();
  }

  /** 宣告两国战争，主动标注接壤边境省份为交战区，并在双方已关联词条时同步写入关系网。 */
  function handleDeclareWar() {
    if (!attackerId || !defenderId || attackerId === defenderId) return;
    const resolvedWarName = warName.trim();
    const label = resolvedWarName || `${attackerState?.name ?? attackerId} – ${defenderState?.name ?? defenderId}`;
    const commitUndo = captureUndo(label);
    const { markedProvinceIds } = useMapStore.getState().declareWar(mapId, attackerId, defenderId, {
      name: resolvedWarName || undefined,
      autoMarkFrontline: true,
    });
    commitUndo();

    if (syncWarToGraph && attackerState?.linkedEntryId && defenderState?.linkedEntryId) {
      const relStore = useRelationshipStore.getState();
      const sourceId = attackerState.linkedEntryId;
      const targetId = defenderState.linkedEntryId;
      const exists = relStore.relationships.some(
        (item) =>
          item.type === "At war with" &&
          item.status === "current" &&
          ((item.sourceEntryId === sourceId && item.targetEntryId === targetId) ||
            (item.sourceEntryId === targetId && item.targetEntryId === sourceId)),
      );
      if (!exists) {
        relStore.createRelationship({
          sourceEntryId: sourceId,
          targetEntryId: targetId,
          type: "At war with",
          inverseLabel: "At war with",
          direction: "mutual",
          strength: 9,
          status: "current",
          startYear: activeSnapshotYear ?? null,
          endYear: null,
          description: resolvedWarName || `${attackerState.name} – ${defenderState.name}`,
          tags: [],
        });
      }
    }

    setWarName("");
    setWarMessage(
      markedProvinceIds.length > 0
        ? t("map.warDeclaredMarked", { count: markedProvinceIds.length })
        : t("map.warDeclaredNoBorder"),
    );
    if (markedProvinceIds[0]) {
      onSelectProvince(markedProvinceIds[0]);
    }
    onStageChanged();
  }

  /** 结束战争并将关系网中对应的活跃交战关系标记为过往。 */
  function handleEndWar(war: MapWarRecord) {
    const commitUndo = captureUndo(war.name);
    useMapStore.getState().endWar(mapId, war.id, { clearWarzones: true });
    commitUndo();
    const aState = states.find((s) => s.id === war.attackerStateId);
    const dState = states.find((s) => s.id === war.defenderStateId);
    if (aState?.linkedEntryId && dState?.linkedEntryId) {
      const relStore = useRelationshipStore.getState();
      const matched = relStore.relationships.filter(
        (item) =>
          item.type === "At war with" &&
          item.status === "current" &&
          ((item.sourceEntryId === aState.linkedEntryId && item.targetEntryId === dState.linkedEntryId) ||
            (item.sourceEntryId === dState.linkedEntryId && item.targetEntryId === aState.linkedEntryId)),
      );
      for (const rel of matched) {
        relStore.updateRelationship(rel.id, {
          status: "former",
          ...(activeSnapshotYear !== null && activeSnapshotYear !== undefined ? { endYear: activeSnapshotYear } : {}),
        });
      }
    }
    onStageChanged();
  }

  const warzoneCount = Object.values(provinces).filter(
    (item) => item.status === "warzone" || item.status === "besieged",
  ).length;

  const orgEntries = entries.filter((entry) => entry.type === "Organization");

  return (
    <aside className="ws-compact-surface flex min-h-0 flex-col overflow-y-auto p-4">
      <div className="grid grid-cols-2 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-1">
        <button
          type="button"
          onClick={() => setTab("province")}
          className={`rounded-full py-1.5 text-xs font-semibold transition ${
            tab === "province" ? "bg-[var(--surface-solid)] text-[var(--text)] shadow-sm" : "text-[var(--text-muted)]"
          }`}
        >
          {t("map.provinceTab")}
        </button>
        <button
          type="button"
          onClick={() => setTab("wars")}
          className={`flex items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold transition ${
            tab === "wars" ? "bg-[var(--surface-solid)] text-[var(--text)] shadow-sm" : "text-[var(--text-muted)]"
          }`}
        >
          <Swords size={12} />
          {t("map.warsAndStatesTab")}
          {warzoneCount > 0 ? (
            <span className="rounded-full px-1.5 text-xs text-white" style={{ background: "#dc2626" }}>{warzoneCount}</span>
          ) : null}
        </button>
      </div>

      {tab === "province" ? (
        geom && stage ? (
          <div className="mt-4 space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="ws-eyebrow">{t("map.provinceEyebrow")}</p>
                {onFocusProvince ? (
                  <button
                    type="button"
                    onClick={() => onFocusProvince(geom.id)}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-muted)] transition hover:text-[var(--text)]"
                    title={t("map.focusProvince")}
                    aria-label={t("map.focusProvince")}
                  >
                    <Focus size={12} />
                    {t("map.focusProvince")}
                  </button>
                ) : null}
              </div>
              <input
                value={stage.name ?? geom.name}
                disabled={!editMode}
                onChange={(event) => updateProvince({ name: event.target.value })}
                className="ws-display mt-1 w-full bg-transparent text-2xl font-semibold outline-none"
              />
              <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <span>{t("map.capitalLabel")}:</span>
                <input
                  value={stage.capitalName ?? geom.capitalName}
                  disabled={!editMode}
                  onChange={(event) => updateProvince({ capitalName: event.target.value })}
                  className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 font-medium text-[var(--text)] outline-none focus:bg-[var(--surface-solid)]"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  {t("map.ownerState")}
                </span>
                <label className="flex cursor-pointer items-center gap-1 text-xs text-[var(--text-muted)]">
                  <input
                    type="checkbox"
                    checked={autoMarkWarzoneOnOwnerChange}
                    onChange={(e) => onToggleAutoMarkWarzone(e.target.checked)}
                  />
                  {t("map.autoWarzoneOnChange")}
                </label>
              </div>
              <SelectMenu
                value={stage.ownerStateId ?? ""}
                onChange={(value) => updateProvince({ ownerStateId: value || null })}
                ariaLabel={t("map.ownerState")}
                className="h-10 w-full"
                buttonClassName="text-xs"
                options={[
                  { value: "", label: t("map.unclaimedLand") },
                  ...states.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            </div>

            <div>
              <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {t("map.provinceStatusLabel")}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {PROVINCE_STATUSES.map((status) => {
                  const active = stage.status === status;
                  const isWar = status === "warzone" || status === "besieged";
                  return (
                    <button
                      key={status}
                      type="button"
                      disabled={!editMode}
                      onClick={() =>
                        updateProvince({
                          status,
                          contestedWithStateId: status === "peace" ? null : stage.contestedWithStateId,
                        })
                      }
                      aria-pressed={active}
                      style={active && isWar ? { background: "#dc2626", borderColor: "#dc2626", color: "#fff" } : undefined}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-40 ${
                        active && !isWar
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                          : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {t(`map.status.${status}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            {stage.status !== "peace" ? (
              <div>
                <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  {t("map.contestedWithLabel")}
                </span>
                <SelectMenu
                  value={stage.contestedWithStateId ?? ""}
                  onChange={(value) => updateProvince({ contestedWithStateId: value || null })}
                  ariaLabel={t("map.contestedWithLabel")}
                  className="h-10 w-full"
                  buttonClassName="text-xs"
                  options={[
                    { value: "", label: t("map.noContestedState") },
                    ...states
                      .filter((s) => s.id !== stage.ownerStateId)
                      .map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
              </div>
            ) : null}

            <label className="block">
              <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {t("map.provinceDescription")}
              </span>
              <textarea
                value={stage.description}
                readOnly={!editMode}
                onChange={(event) => updateProvince({ description: event.target.value })}
                rows={5}
                placeholder={editMode ? t("map.provinceDescriptionPlaceholder") : t("map.hoverNoDescription")}
                className="ws-input w-full rounded-xl p-3 text-xs leading-5"
              />
            </label>

            <details className="rounded-xl border border-[var(--border)] p-3" open>
              <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {t("map.linkedEntries", { count: stage.linkedEntryIds.length })}
              </summary>
              {editMode ? (
                <button
                  type="button"
                  onClick={handleCreateLocationEntryForProvince}
                  className="ws-button-secondary mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold"
                >
                  <BookPlus size={13} />
                  {t("map.createLocationEntry")}
                </button>
              ) : null}
              <div className="mt-2.5 max-h-40 space-y-1 overflow-y-auto">
                {entries.map((entry) => (
                  <label key={entry.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-1.5 hover:bg-[var(--surface-muted)]">
                    <input
                      type="checkbox"
                      disabled={!editMode}
                      checked={stage.linkedEntryIds.includes(entry.id)}
                      onChange={() => toggleEntry(entry.id)}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs">
                      <b>{entry.title}</b>
                      <span className="ml-1 text-[var(--text-faint)]">{t(`type.${entry.type}`)}</span>
                    </span>
                    {stage.linkedEntryIds.includes(entry.id) ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.preventDefault();
                          navigate(`/entries/${entry.id}`);
                        }}
                      >
                        <ChevronRight size={14} />
                      </button>
                    ) : null}
                  </label>
                ))}
              </div>
            </details>

            <details className="rounded-xl border border-[var(--border)] p-3" open>
              <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {t("map.linkedManuscriptScenes", { count: linkedScenes.length })}
              </summary>
              {editMode && targetManuscriptId ? (
                <button
                  type="button"
                  onClick={handleCreateSceneInProvince}
                  className="ws-button-secondary mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold"
                >
                  <FileText size={13} />
                  {t("map.createSceneInProvince")}
                </button>
              ) : null}
              {linkedScenes.length > 0 ? (
                <div className="mt-2.5 max-h-36 space-y-1 overflow-y-auto">
                  {linkedScenes.map((scene) => {
                    const bookTitle = manuscripts.find((m) => m.id === scene.manuscriptId)?.title;
                    return (
                      <button
                        key={scene.id}
                        type="button"
                        onClick={() => navigate(`/manuscript?node=${encodeURIComponent(scene.id)}`)}
                        className="flex w-full items-center gap-2 rounded-lg bg-[var(--surface-muted)] px-2.5 py-1.5 text-left text-xs transition hover:bg-[var(--surface-solid)]"
                      >
                        <FileText size={12} className="shrink-0 text-[var(--accent)]" />
                        <span className="min-w-0 flex-1 truncate font-medium text-[var(--text)]">
                          {scene.title}
                        </span>
                        {bookTitle ? (
                          <span className="max-w-24 truncate text-[11px] text-[var(--text-faint)]">
                            {bookTitle}
                          </span>
                        ) : null}
                        <ChevronRight size={13} className="shrink-0 text-[var(--text-faint)]" />
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </details>
          </div>
        ) : (
          <div className="flex min-h-64 flex-col items-center justify-center p-4 text-center">
            <MapPin size={26} className="text-[var(--text-faint)]" />
            <h3 className="ws-display mt-3 text-xl font-semibold">{t("map.selectProvinceTitle")}</h3>
            <p className="mt-1.5 text-xs leading-5 text-[var(--text-muted)]">{t("map.selectProvinceHelp")}</p>
          </div>
        )
      ) : (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-red-500/10 p-3">
            <div className="flex items-center gap-2 text-xs font-bold text-red-500">
              <ShieldAlert size={14} />
              {t("map.declareWarTitle")}
            </div>
            <p className="mt-1 text-xs leading-4 text-[var(--text-muted)]">{t("map.declareWarHelp")}</p>
            <div className="mt-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <SelectMenu
                  value={attackerId}
                  onChange={setAttackerId}
                  ariaLabel={t("map.attackerState")}
                  className="h-9 w-full"
                  buttonClassName="text-xs"
                  options={states.map((s) => ({ value: s.id, label: s.name }))}
                />
                <SelectMenu
                  value={defenderId}
                  onChange={setDefenderId}
                  ariaLabel={t("map.defenderState")}
                  className="h-9 w-full"
                  buttonClassName="text-xs"
                  options={states.map((s) => ({ value: s.id, label: s.name }))}
                />
              </div>
              <input
                value={warName}
                onChange={(e) => setWarName(e.target.value)}
                placeholder={t("map.warNamePlaceholder")}
                className="ws-input h-9 w-full rounded-lg px-2.5 text-xs"
              />
              {bothStatesHaveEntries ? (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={syncWarToGraph}
                    onChange={(e) => setSyncWarToGraph(e.target.checked)}
                  />
                  {t("map.syncWarToGraph")}
                </label>
              ) : null}
              <button
                type="button"
                disabled={!attackerId || !defenderId || attackerId === defenderId}
                onClick={handleDeclareWar}
                style={{ background: "#dc2626", color: "#fff" }}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-40"
              >
                <Swords size={13} />
                {t("map.declareWarAction")}
              </button>
              {warMessage ? (
                <p className="text-xs font-medium text-red-500">{warMessage}</p>
              ) : null}
            </div>
          </div>

          {wars.length > 0 ? (
            <div className="space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {t("map.activeWarsList")}
              </span>
              {wars.map((war) => {
                const a = states.find((s) => s.id === war.attackerStateId)?.name ?? war.attackerStateId;
                const d = states.find((s) => s.id === war.defenderStateId)?.name ?? war.defenderStateId;
                return (
                  <div key={war.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[var(--text)]">{war.name}</p>
                      <p className="truncate text-xs text-[var(--text-faint)]">{a} ⚔ {d}</p>
                    </div>
                    {war.active ? (
                      <button
                        type="button"
                        onClick={() => handleEndWar(war)}
                        className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] px-2 py-1 text-xs font-semibold hover:bg-[var(--surface-muted)]"
                      >
                        {t("map.endWar")}
                      </button>
                    ) : (
                      <span className="shrink-0 text-xs text-[var(--text-faint)]">{t("map.warEnded")}</span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-faint)]">
              <Flag size={11} />
              {t("map.statesListTitle")} ({states.length})
            </span>
            <div className="flex gap-1.5">
              <input
                type="color"
                value={newStateColor}
                onChange={(e) => setNewStateColor(e.target.value)}
                className="h-9 w-9 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <input
                value={newStateName}
                onChange={(e) => setNewStateName(e.target.value)}
                placeholder={t("map.newStatePlaceholder")}
                className="ws-input h-9 min-w-0 flex-1 rounded-lg px-2.5 text-xs"
              />
              <button
                type="button"
                onClick={handleCreateState}
                disabled={!newStateName.trim()}
                className="ws-button-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg disabled:opacity-40"
                title={t("map.addState")}
              >
                <Plus size={14} />
              </button>
            </div>
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {states.map((s) => {
                const linkedOrg = s.linkedEntryId ? entries.find((e) => e.id === s.linkedEntryId) : null;
                return (
                <div key={s.id} className="rounded-lg border border-[var(--border)] px-2 py-1.5 hover:bg-[var(--surface-muted)]">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={s.color}
                      onChange={(e) => {
                        useMapStore.getState().upsertStageState(mapId, { ...s, color: e.target.value });
                        onStageChanged();
                      }}
                      className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <input
                      value={s.name}
                      onChange={(e) => {
                        useMapStore.getState().upsertStageState(mapId, { ...s, name: e.target.value });
                        onStageChanged();
                      }}
                      className="min-w-0 flex-1 bg-transparent text-xs font-medium outline-none"
                    />
                    {s.capitalProvinceId && onFocusProvince ? (
                      <button
                        type="button"
                        onClick={() => onFocusProvince(s.capitalProvinceId!)}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-faint)] hover:bg-[var(--surface-solid)] hover:text-[var(--text)]"
                        title={t("map.focusProvince")}
                        aria-label={t("map.focusProvince")}
                      >
                        <Focus size={12} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        useMapStore.getState().deleteStageState(mapId, s.id);
                        onStageChanged();
                      }}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-faint)] hover:bg-red-500/10 hover:text-red-500"
                      title={t("common.delete")}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 pl-7">
                    {linkedOrg ? (
                      <>
                        <button
                          type="button"
                          onClick={() => navigate(`/entries/${linkedOrg.id}`)}
                          className="inline-flex min-w-0 flex-1 items-center gap-1 truncate text-xs font-medium text-[var(--accent-strong)] hover:underline"
                        >
                          <Link2 size={11} className="shrink-0" />
                          <span className="truncate">{linkedOrg.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            useMapStore.getState().upsertStageState(mapId, { ...s, linkedEntryId: null });
                            onStageChanged();
                          }}
                          className="text-[var(--text-faint)] hover:text-red-500"
                          title={t("map.unlinkOrgEntry")}
                        >
                          <X size={11} />
                        </button>
                      </>
                    ) : (
                      <>
                        <SelectMenu
                          value=""
                          onChange={(entryId) => {
                            if (!entryId) return;
                            useMapStore.getState().upsertStageState(mapId, { ...s, linkedEntryId: entryId });
                            onStageChanged();
                          }}
                          ariaLabel={t("map.bindOrgEntry")}
                          className="h-7 min-w-0 flex-1"
                          buttonClassName="rounded px-1.5 text-xs"
                          options={[
                            { value: "", label: t("map.bindOrgEntry") },
                            ...orgEntries.map((e) => ({ value: e.id, label: e.title })),
                          ]}
                        />
                        <button
                          type="button"
                          onClick={() => handleCreateOrgEntryForState(s)}
                          className="ws-button-secondary inline-flex h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-semibold"
                          title={t("map.createOrgEntry")}
                        >
                          <BookPlus size={11} />
                          {t("common.create")}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
