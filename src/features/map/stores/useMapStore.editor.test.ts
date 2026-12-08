import { beforeEach, describe, expect, it } from "vitest";
import { useMapStore, resolveActiveStageBundle } from "./useMapStore";
import type { GeneratedMapData } from "../types";
import { DEFAULT_MAP_GENERATION_CONFIG } from "../generator/generateProceduralMap";

function createTestGeneratedData(): GeneratedMapData {
  return {
    config: { ...DEFAULT_MAP_GENERATION_CONFIG },
    width: 1600,
    height: 900,
    rivers: [],
    provinces: [
      {
        id: "prov-a",
        name: "Northmarch",
        capitalName: "Frostkeep",
        biomeId: 6,
        avgElevation: 35,
        terrain: "plain",
        center: [200, 200],
        rings: [[[100, 100], [300, 100], [300, 300], [100, 300]]],
        neighbors: ["prov-b"],
        area: 40000,
      },
      {
        id: "prov-b",
        name: "Sunreach",
        capitalName: "Sunport",
        biomeId: 4,
        avgElevation: 42,
        terrain: "hill",
        center: [400, 200],
        rings: [[[300, 100], [500, 100], [500, 300], [300, 300]]],
        neighbors: ["prov-a", "prov-c"],
        area: 40000,
      },
      {
        id: "prov-c",
        name: "Deepvale",
        capitalName: "Valehold",
        biomeId: 6,
        avgElevation: 28,
        terrain: "plain",
        center: [600, 200],
        rings: [[[500, 100], [700, 100], [700, 300], [500, 300]]],
        neighbors: ["prov-b"],
        area: 40000,
      },
    ],
    baseStates: [
      { id: "state-1", name: "Alpha", color: "#fb8072", capitalProvinceId: "prov-a", description: "", linkedEntryId: null },
      { id: "state-2", name: "Beta", color: "#80b1d3", capitalProvinceId: "prov-c", description: "", linkedEntryId: null },
    ],
    baseProvinces: {
      "prov-a": { ownerStateId: "state-1", status: "peace", contestedWithStateId: null, description: "Calm north", customColor: null, linkedEntryIds: [] },
      "prov-b": { ownerStateId: "state-2", status: "peace", contestedWithStateId: null, description: "Border province", customColor: null, linkedEntryIds: [] },
      "prov-c": { ownerStateId: "state-2", status: "peace", contestedWithStateId: null, description: "Heartland", customColor: null, linkedEntryIds: [] },
    },
    baseWars: [],
  };
}

describe("useMapStore novel editor and historical snapshots", () => {
  beforeEach(() => {
    useMapStore.setState({
      maps: [{ id: "map-1", name: "Test Map", scale: "World", description: "", createdAt: "2026-01-01" }],
      activeMapId: "map-1",
      layers: [{ id: "layer-1", mapId: "map-1", name: "Places", color: "#986e36", visible: true }],
      markers: [],
      connections: [],
      generatedMaps: {},
      snapshots: [],
      activeSnapshotByMap: {},
    });
    useMapStore.getState().registerGeneratedMap("map-1", createTestGeneratedData());
  });

  it("automatically marks border provinces as warzones when declaring war", () => {
    const result = useMapStore.getState().declareWar("map-1", "state-1", "state-2", {
      name: "Border Clash",
      autoMarkFrontline: true,
    });
    expect(result.warId).toBeTruthy();
    expect(result.markedProvinceIds.sort()).toEqual(["prov-a", "prov-b"]);

    const bundle = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!;
    expect(bundle.provinces["prov-a"].status).toBe("warzone");
    expect(bundle.provinces["prov-a"].contestedWithStateId).toBe("state-2");
    expect(bundle.provinces["prov-b"].status).toBe("warzone");
    expect(bundle.provinces["prov-b"].contestedWithStateId).toBe("state-1");
    expect(bundle.provinces["prov-c"].status).toBe("peace");
  });

  it("automatically marks province as warzone when owner changes with autoMarkWarzoneOnOwnerChange", () => {
    const res = useMapStore.getState().updateStageProvince(
      "map-1",
      "prov-c",
      { ownerStateId: "state-1", description: "Captured during autumn offensive" },
      { autoMarkWarzoneOnOwnerChange: true },
    );
    expect(res.markedWarzone).toBe(true);
    const bundle = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!;
    expect(bundle.provinces["prov-c"].status).toBe("warzone");
    expect(bundle.provinces["prov-c"].contestedWithStateId).toBe("state-2");
    expect(bundle.wars.length).toBe(1);
    expect(bundle.wars[0].active).toBe(true);
  });

  it("isolates province edits and descriptions across historical snapshots", () => {
    const snapId = useMapStore.getState().createSnapshot({
      mapId: "map-1",
      title: "Year 12 War",
      year: 12,
      timelineItemId: "tl-1",
      previewDataUrl: "data:image/png;base64,AA==",
    });
    expect(snapId).toBeTruthy();

    useMapStore.getState().updateStageProvince("map-1", "prov-b", {
      status: "warzone",
      description: "Year 12 siege",
    });

    // 切回基础态，确认未污染基础态描述与交战状态
    useMapStore.getState().setActiveSnapshot("map-1", null);
    const baseBundle = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!;
    expect(baseBundle.provinces["prov-b"].status).toBe("peace");
    expect(baseBundle.provinces["prov-b"].description).toBe("Border province");

    // 切回快照，确认编辑已保存
    useMapStore.getState().setActiveSnapshot("map-1", snapId);
    const snapBundle = resolveActiveStageBundle(useMapStore.getState(), "map-1").bundle!;
    expect(snapBundle.provinces["prov-b"].status).toBe("warzone");
    expect(snapBundle.provinces["prov-b"].description).toBe("Year 12 siege");

    // 解绑时间轴引用
    useMapStore.getState().clearTimelineBinding("tl-1");
    expect(useMapStore.getState().snapshots[0].timelineItemId).toBeNull();
  });
});
