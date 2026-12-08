import { beforeEach, describe, expect, it } from "vitest";
import { useCanvasStore } from "../canvas/stores/useCanvasStore";
import { deleteEntriesCascade } from "../entries/actions/deleteEntryCascade";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { buildCreativeContext } from "../manuscript/creativeFlow";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { repairWorkspaceData } from "../settings/repairWorkspaceData";
import { scanWorkspaceHealth } from "../settings/dataHealth";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import { useUndoStore } from "../../shared/undo/useUndoStore";
import { removeTimelineItemWithUndo } from "../../shared/undo/workspaceUndoActions";
import { DEFAULT_MAP_GENERATION_CONFIG } from "./generator/generateProceduralMap";
import { cloneStageBundle, resolveActiveStageBundle, useMapStore } from "./stores/useMapStore";
import type { GeneratedMapData } from "./types";

function createSampleGeneratedMap(): GeneratedMapData {
  return {
    config: { ...DEFAULT_MAP_GENERATION_CONFIG },
    width: 1600,
    height: 900,
    rivers: [],
    provinces: [
      {
        id: "prov-1",
        name: "Ironford",
        capitalName: "Ironkeep",
        biomeId: 6,
        avgElevation: 45,
        terrain: "hill",
        center: [300, 300],
        rings: [[[200, 200], [400, 200], [400, 400], [200, 400]]],
        neighbors: [],
        area: 40000,
      },
    ],
    baseStates: [
      {
        id: "state-1",
        name: "North Crown",
        color: "#fb8072",
        capitalProvinceId: "prov-1",
        description: "",
        linkedEntryId: "entry-org-1",
      },
    ],
    baseProvinces: {
      "prov-1": {
        name: "Ironford",
        capitalName: "Ironkeep",
        ownerStateId: "state-1",
        status: "warzone",
        contestedWithStateId: null,
        description: "The iron bridge is contested by northern vanguard.",
        customColor: null,
        linkedEntryIds: ["entry-loc-1"],
      },
    },
    baseWars: [
      {
        id: "war-1",
        name: "Ironford Clash",
        attackerStateId: "state-1",
        defenderStateId: "state-2",
        active: true,
        notes: "",
      },
    ],
  };
}

describe("cross-module synergy across map, timeline, manuscript, entries, and health", () => {
  beforeEach(() => {
    useEntryStore.setState({
      entries: [
        {
          id: "entry-loc-1",
          title: "Ironford",
          type: "Location",
          summary: "River crossing.",
          content: "",
          tags: [],
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
        },
        {
          id: "entry-org-1",
          title: "North Crown",
          type: "Organization",
          summary: "Northern realm.",
          content: "",
          tags: [],
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
        },
      ],
      revisions: [],
    });
    useRelationshipStore.setState({ relationships: [] });
    useTimelineStore.setState({ items: [], eras: [] });
    useCanvasStore.setState({ cards: [], connections: [] });
    useMapStore.setState({
      maps: [{ id: "map-1", name: "Realm Atlas", scale: "World", description: "", createdAt: "2026-01-01", kind: "generated" }],
      activeMapId: "map-1",
      layers: [{ id: "layer-1", mapId: "map-1", name: "Places", color: "#986e36", visible: true }],
      markers: [],
      connections: [],
      generatedMaps: { "map-1": createSampleGeneratedMap() },
      snapshots: [],
      activeSnapshotByMap: { "map-1": null },
    });
  });

  it("injects map snapshot warzones and province stage descriptions into buildCreativeContext and updates fingerprint", () => {
    const snapId = useMapStore.getState().createSnapshot({
      mapId: "map-1",
      title: "Siege of Ironford",
      year: 102,
      summary: "Bridge battle",
      timelineItemId: "tl-1",
    })!;
    const timelineItem = {
      id: "tl-1",
      entryId: null,
      title: "Siege of Ironford",
      startYear: 102,
      endYear: null,
      description: "First clash at the river.",
      color: null,
      mapId: "map-1",
      mapSnapshotId: snapId,
    };
    const commonArgs = {
      worldId: "world-1",
      world: { name: "Test World", description: "Desc", memo: "", createdAt: "", updatedAt: "" },
      manuscript: { id: "ms-1", worldId: "world-1", title: "Book", synopsis: "", status: "drafting" as const, targetWordCount: null, createdAt: "", updatedAt: "" },
      node: {
        id: "sec-1",
        manuscriptId: "ms-1",
        parentId: null,
        kind: "chapter" as const,
        title: "Chapter 1",
        synopsis: "",
        content: "",
        order: 0,
        status: "draft" as const,
        povEntryId: null,
        characterEntryIds: [],
        locationEntryIds: ["entry-loc-1"],
        timelineItemIds: ["tl-1"],
        createdAt: "",
        updatedAt: "",
      },
      nodes: [],
      entries: useEntryStore.getState().entries,
      timelineItems: [timelineItem],
    };

    const ctx1 = buildCreativeContext({
      ...commonArgs,
      mapSnapshots: useMapStore.getState().snapshots,
      generatedMaps: useMapStore.getState().generatedMaps,
    });
    expect(ctx1.text).toContain("Ironford Clash");
    expect(ctx1.text).toContain("The iron bridge is contested by northern vanguard.");

    useMapStore.getState().updateStageProvince("map-1", "prov-1", {
      description: "Bridge destroyed in winter counterattack.",
    });
    const ctx2 = buildCreativeContext({
      ...commonArgs,
      mapSnapshots: useMapStore.getState().snapshots,
      generatedMaps: useMapStore.getState().generatedMaps,
    });
    expect(ctx2.text).toContain("Bridge destroyed in winter counterattack.");
    expect(ctx2.fingerprint).not.toBe(ctx1.fingerprint);
  });

  it("restores timeline-to-snapshot binding when undoing timeline item deletion", () => {
    const snapId = useMapStore.getState().createSnapshot({
      mapId: "map-1",
      title: "Winter Truce",
      year: 105,
      timelineItemId: "tl-undo",
    })!;
    useTimelineStore.setState({
      items: [{
        id: "tl-undo",
        entryId: null,
        title: "Winter Truce",
        startYear: 105,
        endYear: null,
        description: "",
        color: null,
        mapId: "map-1",
        mapSnapshotId: snapId,
      }],
    });

    removeTimelineItemWithUndo("tl-undo", "Winter Truce");
    expect(useTimelineStore.getState().items.length).toBe(0);
    expect(useMapStore.getState().snapshots[0].timelineItemId).toBeNull();

    useUndoStore.getState().undo();
    expect(useTimelineStore.getState().items.length).toBe(1);
    expect(useMapStore.getState().snapshots[0].timelineItemId).toBe("tl-undo");
  });

  it("cleans and restores generated map entry references on cascade delete and undo", () => {
    deleteEntriesCascade(["entry-loc-1", "entry-org-1"]);
    const afterDelete = useMapStore.getState().generatedMaps["map-1"];
    expect(afterDelete.baseStates[0].linkedEntryId).toBeNull();
    expect(afterDelete.baseProvinces["prov-1"].linkedEntryIds).toEqual([]);

    useUndoStore.getState().undo();
    const afterUndo = useMapStore.getState().generatedMaps["map-1"];
    expect(afterUndo.baseStates[0].linkedEntryId).toBe("entry-org-1");
    expect(afterUndo.baseProvinces["prov-1"].linkedEntryIds).toEqual(["entry-loc-1"]);
  });

  it("detects and repairs orphaned map snapshot and timeline map references in workspace health", () => {
    useTimelineStore.setState({
      items: [{
        id: "tl-bad",
        entryId: null,
        title: "Orphaned",
        startYear: 10,
        endYear: null,
        description: "",
        color: null,
        mapId: "missing-map",
        mapSnapshotId: "missing-snap",
      }],
    });
    useMapStore.setState((state) => ({
      activeSnapshotByMap: { "map-1": "missing-snap" },
      snapshots: [{
        id: "snap-bad",
        mapId: "map-1",
        timelineItemId: "missing-tl",
        year: 10,
        title: "Snap",
        summary: "",
        states: [{ id: "s1", name: "S", color: "#fff", capitalProvinceId: null, description: "", linkedEntryId: "missing-entry" }],
        provinces: {
          "prov-1": { ownerStateId: "s1", status: "peace", contestedWithStateId: null, description: "", customColor: null, linkedEntryIds: ["missing-entry"] },
        },
        wars: [],
        previewDataUrl: null,
        updatedAt: "",
      }],
      generatedMaps: {
        ...state.generatedMaps,
        "missing-map": createSampleGeneratedMap(),
      },
    }));

    const preReport = scanWorkspaceHealth({
      entries: useEntryStore.getState().entries,
      relationships: [],
      timelineItems: useTimelineStore.getState().items,
      maps: useMapStore.getState().maps,
      activeMapId: useMapStore.getState().activeMapId,
      layers: useMapStore.getState().layers,
      markers: [],
      mapConnections: [],
      generatedMaps: useMapStore.getState().generatedMaps,
      snapshots: useMapStore.getState().snapshots,
      activeSnapshotByMap: useMapStore.getState().activeSnapshotByMap,
      canvasCards: [],
      canvasConnections: [],
    });
    expect(preReport.total).toBeGreaterThan(0);
    expect(preReport.mapSnapshots).toBeGreaterThan(0);

    repairWorkspaceData();

    const postReport = scanWorkspaceHealth({
      entries: useEntryStore.getState().entries,
      relationships: [],
      timelineItems: useTimelineStore.getState().items,
      maps: useMapStore.getState().maps,
      activeMapId: useMapStore.getState().activeMapId,
      layers: useMapStore.getState().layers,
      markers: [],
      mapConnections: [],
      generatedMaps: useMapStore.getState().generatedMaps,
      snapshots: useMapStore.getState().snapshots,
      activeSnapshotByMap: useMapStore.getState().activeSnapshotByMap,
      canvasCards: [],
      canvasConnections: [],
    });
    expect(postReport.total).toBe(0);
  });

  it("restores province ownership, warzone status, and war records via replaceStageBundle", () => {
    const initialBundle = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!;
    const backup = cloneStageBundle(initialBundle);

    useMapStore.getState().upsertStageState("map-1", {
      id: "state-3",
      name: "South League",
      color: "#80b1d3",
      capitalProvinceId: null,
      description: "",
      linkedEntryId: null,
    });
    useMapStore.getState().updateStageProvince(
      "map-1",
      "prov-1",
      { ownerStateId: "state-3", description: "Captured by southern league." },
      { autoMarkWarzoneOnOwnerChange: true },
    );

    const mutated = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!;
    expect(mutated.provinces["prov-1"].ownerStateId).toBe("state-3");
    expect(mutated.provinces["prov-1"].status).toBe("warzone");
    expect(mutated.wars.some((w) => w.attackerStateId === "state-3")).toBe(true);

    useMapStore.getState().replaceStageBundle("map-1", null, backup);
    const restored = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!;
    expect(restored.states).toHaveLength(1);
    expect(restored.provinces["prov-1"].ownerStateId).toBe("state-1");
    expect(restored.provinces["prov-1"].description).toBe("The iron bridge is contested by northern vanguard.");
    expect(restored.wars).toHaveLength(1);

    const snapId = useMapStore.getState().createSnapshot({
      mapId: "map-1",
      title: "Year 200",
      year: 200,
    })!;
    const snapBackup = cloneStageBundle(resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!);
    useMapStore.getState().updateStageProvince("map-1", "prov-1", { status: "treaty" });
    expect(resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!.provinces["prov-1"].status).toBe("treaty");

    useMapStore.getState().replaceStageBundle("map-1", snapId, snapBackup);
    expect(resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!.provinces["prov-1"].status).toBe("warzone");
  });

  it("binds a timeline event and map historical snapshot bidirectionally", () => {
    const tlId = useTimelineStore.getState().createItem({
      entryId: null,
      title: "Crossing of Ironford",
      startYear: 240,
      endYear: null,
      description: "River crossing campaign.",
      color: null,
    });
    const item = useTimelineStore.getState().items.find((i) => i.id === tlId)!;
    const snapId = useMapStore.getState().createSnapshot({
      mapId: "map-1",
      title: item.title,
      year: item.startYear,
      summary: item.description,
      timelineItemId: item.id,
    })!;
    useTimelineStore.getState().updateItem(item.id, {
      mapId: "map-1",
      mapSnapshotId: snapId,
    });

    const updatedItem = useTimelineStore.getState().items.find((i) => i.id === tlId)!;
    const createdSnap = useMapStore.getState().snapshots.find((s) => s.id === snapId)!;
    expect(updatedItem.mapId).toBe("map-1");
    expect(updatedItem.mapSnapshotId).toBe(snapId);
    expect(createdSnap.timelineItemId).toBe(tlId);
    expect(createdSnap.year).toBe(240);
  });

  it("links province location entries and snapshot timeline events with manuscript chapters", () => {
    const tlId = useTimelineStore.getState().createItem({
      entryId: null,
      title: "Bridgefall",
      startYear: 310,
      endYear: null,
      description: "Northern vanguard holds Ironford.",
      color: null,
    });
    const snapId = useMapStore.getState().createSnapshot({
      mapId: "map-1",
      title: "Bridgefall",
      year: 310,
      timelineItemId: tlId,
    })!;
    useTimelineStore.getState().updateItem(tlId, { mapId: "map-1", mapSnapshotId: snapId });

    const msId = useManuscriptStore.getState().createManuscript("world-1", "Chronicles");
    const nodeId = useManuscriptStore.getState().createNode(msId, null, "chapter", "Ironford Siege");
    useManuscriptStore.getState().updateNode(nodeId, {
      locationEntryIds: ["entry-loc-1"],
      timelineItemIds: [tlId],
    });

    const node = useManuscriptStore.getState().nodes.find((n) => n.id === nodeId)!;
    const provStage = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!.provinces["prov-1"];
    const matchesByLocation = node.locationEntryIds.some((id) => provStage.linkedEntryIds.includes(id));
    expect(matchesByLocation).toBe(true);
    expect(node.timelineItemIds).toContain(tlId);

    const manuscript = useManuscriptStore.getState().manuscripts.find((m) => m.id === msId)!;
    const ctx = buildCreativeContext({
      worldId: "world-1",
      world: { name: "Test World", description: "Desc", memo: "", createdAt: "", updatedAt: "" },
      manuscript,
      node,
      nodes: useManuscriptStore.getState().nodes,
      entries: useEntryStore.getState().entries,
      timelineItems: useTimelineStore.getState().items,
      mapSnapshots: useMapStore.getState().snapshots,
      generatedMaps: useMapStore.getState().generatedMaps,
    });
    expect(ctx.text).toContain("Ironford Siege");
    expect(ctx.text).toContain("Bridgefall");
    expect(ctx.text).toContain("The iron bridge is contested by northern vanguard.");
  });
});
