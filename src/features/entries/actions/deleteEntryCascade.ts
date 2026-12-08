import { useUndoStore } from "../../../shared/undo/useUndoStore";
import { useCanvasStore } from "../../canvas/stores/useCanvasStore";
import { useRelationshipStore } from "../../graph/stores/useRelationshipStore";
import { useMapStore } from "../../map/stores/useMapStore";
import { useTimelineStore } from "../../timeline/stores/useTimelineStore";
import { useEntryStore } from "../stores/useEntryStore";

/** 原子级联删除一个或多个词条及其关联数据（关系、时间轴、地图标记、画布卡片），并支持单次撤销恢复。 */
export function deleteEntriesCascade(entryIds: string[], undoLabel?: string) {
  const uniqueIds = Array.from(new Set(entryIds));
  if (uniqueIds.length === 0) return;

  const entryState = useEntryStore.getState();
  const targetEntries = uniqueIds
    .map((id) => {
      const index = entryState.entries.findIndex((entry) => entry.id === id);
      const entry = index >= 0 ? entryState.entries[index] : undefined;
      return entry ? { index, entry } : null;
    })
    .filter((item): item is { index: number; entry: (typeof entryState.entries)[number] } => item !== null)
    .sort((left, right) => left.index - right.index);

  if (targetEntries.length === 0) return;

  const targetIdSet = new Set(targetEntries.map((item) => item.entry.id));
  const relationships = useRelationshipStore.getState().relationships.filter(
    (item) => targetIdSet.has(item.sourceEntryId) || targetIdSet.has(item.targetEntryId),
  );
  const timelineItems = useTimelineStore.getState().items.filter(
    (item) => item.entryId !== null && targetIdSet.has(item.entryId),
  );
  const removedMarkerEntryIds = new Map<string, string[]>();
  const mapStateBefore = useMapStore.getState();
  for (const marker of mapStateBefore.markers) {
    const matched = marker.entryIds.filter((id) => targetIdSet.has(id));
    if (matched.length > 0) removedMarkerEntryIds.set(marker.id, matched);
  }
  const previousGeneratedMaps = structuredClone(mapStateBefore.generatedMaps);
  const previousSnapshots = structuredClone(mapStateBefore.snapshots);
  const canvasCards = useCanvasStore.getState().cards.filter(
    (card) => card.kind === "entry" && targetIdSet.has(card.entryId),
  );
  const removedCardIds = new Set(canvasCards.map((card) => card.id));
  const canvasConnections = useCanvasStore.getState().connections.filter(
    (item) => removedCardIds.has(item.fromCardId) || removedCardIds.has(item.toCardId),
  );

  for (const { entry } of targetEntries) {
    useRelationshipStore.getState().deleteRelationshipsForEntry(entry.id);
    useTimelineStore.getState().deleteItemsForEntry(entry.id);
    useMapStore.getState().removeEntryReferences(entry.id);
    useCanvasStore.getState().removeEntryCards(entry.id);
    useEntryStore.getState().deleteEntry(entry.id);
  }

  const label = undoLabel ?? (targetEntries.length === 1 ? targetEntries[0].entry.title : `${targetEntries.length}`);
  useUndoStore.getState().show(label, () => {
    useEntryStore.setState((state) => {
      const entries = [...state.entries];
      for (const { index, entry } of targetEntries) {
        if (entries.some((item) => item.id === entry.id)) continue;
        entries.splice(Math.min(index, entries.length), 0, entry);
      }
      return { entries };
    });
    useRelationshipStore.setState((state) => ({
      relationships: [
        ...state.relationships,
        ...relationships.filter((item) => !state.relationships.some((current) => current.id === item.id)),
      ],
    }));
    useTimelineStore.setState((state) => ({
      items: [
        ...state.items,
        ...timelineItems.filter((item) => !state.items.some((current) => current.id === item.id)),
      ],
    }));
    useMapStore.setState((state) => ({
      markers: state.markers.map((marker) => {
        const restoreIds = removedMarkerEntryIds.get(marker.id);
        if (!restoreIds) return marker;
        const missing = restoreIds.filter((id) => !marker.entryIds.includes(id));
        return missing.length ? { ...marker, entryIds: [...marker.entryIds, ...missing] } : marker;
      }),
      generatedMaps: previousGeneratedMaps,
      snapshots: previousSnapshots,
    }));
    useCanvasStore.setState((state) => {
      const cards = [
        ...state.cards,
        ...canvasCards.filter((card) => !state.cards.some((current) => current.id === card.id)),
      ];
      const cardIds = new Set(cards.map((card) => card.id));
      return {
        cards,
        connections: [
          ...state.connections,
          ...canvasConnections.filter(
            (item) =>
              cardIds.has(item.fromCardId) &&
              cardIds.has(item.toCardId) &&
              !state.connections.some((current) => current.id === item.id),
          ),
        ],
      };
    });
  });
}

/** 级联删除单个词条及其所有关联数据。 */
export function deleteEntryCascade(entryId: string) {
  deleteEntriesCascade([entryId]);
}
