import { describe, expect, it } from "vitest";

import {
  WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_VERSION,
  WorkspaceBackupError,
  parseWorkspaceBackup,
  sanitizeWorkspaceData,
  createWorkspaceSnapshot,
  restoreWorkspaceSnapshot,
  remapWorkspaceBackupWorld,
  type WorkspaceBackup,
} from "./workspaceBackup";
import { isolateWorkspaceResources } from "./workspaceResourceIsolation";
import { parseRuicConfig } from "../entries/ruicCardImport";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { createEntryDocument } from "../entries/utils/entryDocument";
import type { CreativeRun } from "../manuscript/creativeFlow";

function createValidBackup(): WorkspaceBackup {
  return {
    format: WORKSPACE_BACKUP_FORMAT,
    version: WORKSPACE_BACKUP_VERSION,
    exportedAt: "2026-07-14T00:00:00.000Z",
    data: {
      world: {
        name: "The Ashen Archive",
        description: "A test world.",
        createdAt: "2026-07-14T00:00:00.000Z",
        updatedAt: "2026-07-14T00:00:00.000Z",
      },
      entries: [
        {
          id: "entry-1",
          title: "Archivist",
          type: "Character",
          summary: "Keeper of the archive.",
          content: "<p>Notes</p>",
          tags: ["archive"],
          createdAt: "2026-07-14T00:00:00.000Z",
          updatedAt: "2026-07-14T00:00:00.000Z",
        },
      ],
      revisions: [],
      relationships: [],
      manuscripts: { items: [], nodes: [], activeManuscriptByWorld: {}, activeNodeByManuscript: {} },
      timeline: {
        items: [],
        eras: [],
        lanes: [{ id: "Other", name: "Other", color: "#777780" }],
        yearFormat: { beforeSuffix: "BCE", afterSuffix: "", zeroLabel: "0" },
        viewport: { centerYear: 0, yearsPerScreen: 500 },
      },
      atlas: {
        maps: [
          {
            id: "map-1",
            name: "Known World",
            scale: "World",
            description: "",
            createdAt: "2026-07-14T00:00:00.000Z",
          },
        ],
        activeMapId: "map-1",
        layers: [
          {
            id: "layer-1",
            mapId: "map-1",
            name: "Places",
            color: "#986e36",
            visible: true,
          },
        ],
        markers: [],
        connections: [],
        images: [],
      },
      assetLibrary: {
        items: [],
        files: [],
      },
      canvas: {
        cards: [],
        connections: [],
        viewport: { zoom: 1 },
      },
      graphSettings: {
        visibleTypes: [
          "Character",
          "Location",
          "Organization",
          "Item",
          "Event",
        ],
        showSecrets: true,
        showOrphans: true,
        nodeRepulsion: 9000,
        linkDistance: 92,
        linkElasticity: 0.9,
        centerGravity: 0.18,
        animationDuration: 500,
        groups: [],
      },
    },
  };
}

function expectBackupError(action: () => unknown, code: WorkspaceBackupError["code"]) {
  try {
    action();
    throw new Error("Expected parsing to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(WorkspaceBackupError);
    expect((error as WorkspaceBackupError).code).toBe(code);
  }
}

describe("parseWorkspaceBackup", () => {
  it("round-trips creative proposals, review bindings, and recovery snapshots", async () => {
    const backup = createValidBackup();
    const baseline = createEntryDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Original", marks: [{ type: "bold" }] }] }] });
    const accepted = createEntryDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Accepted" }] }] });
    const run: CreativeRun = { id: "run-1", worldId: "world-1", manuscriptId: "work-1", nodeId: "chapter-1", createdAt: "2026-01-01", baselineContent: baseline, baselineStatus: "outline", context: { text: "Facts", sources: [{ kind: "world", id: "world-1", title: "Archive" }], fingerprint: "original-context" }, candidate: "Accepted", auditedCandidate: "Accepted", audit: "Coherent", acceptedContent: accepted, acceptedAt: "2026-01-02" };
    run.selection = { from: 1, to: 9, content: baseline };
    run.selectedRevision = "Accepted";
    backup.data.manuscripts.items = [{ id: "work-1", worldId: "world-1", title: "Novel", synopsis: "", status: "drafting", targetWordCount: null, createdAt: "", updatedAt: "" }];
    backup.data.manuscripts.nodes = [{ id: "chapter-1", manuscriptId: "work-1", parentId: null, kind: "chapter", title: "First", synopsis: "", content: accepted, order: 0, status: "draft", povEntryId: null, characterEntryIds: [], locationEntryIds: [], timelineItemIds: [], createdAt: "", updatedAt: "", creativeRun: run }];
    restoreWorkspaceSnapshot(parseWorkspaceBackup(JSON.stringify(backup)));
    const snapshot = await createWorkspaceSnapshot();
    expect(snapshot.data.manuscripts.nodes[0].selectionRun).toEqual(run);
    expect(snapshot.data.manuscripts.nodes[0].creativeRun).toBeUndefined();
    useManuscriptStore.setState({ nodes: [] });
    restoreWorkspaceSnapshot(parseWorkspaceBackup(JSON.stringify(snapshot)));
    expect(useManuscriptStore.getState().nodes[0].selectionRun?.baselineContent).toBe(baseline);
    const imported = remapWorkspaceBackupWorld(backup, "new-world");
    expect(imported.data.manuscripts.items[0].worldId).toBe("new-world");
    expect(imported.data.manuscripts.nodes[0].creativeRun?.worldId).toBe("world-1");
    const wrongOwner = structuredClone(backup);
    wrongOwner.data.manuscripts.nodes[0].creativeRun!.nodeId = "other-section";
    expect(() => parseWorkspaceBackup(JSON.stringify(wrongOwner))).toThrow(WorkspaceBackupError);
    const wrongRange = structuredClone(backup);
    wrongRange.data.manuscripts.nodes[0].creativeRun!.selection!.to = 1;
    expect(() => parseWorkspaceBackup(JSON.stringify(wrongRange))).toThrow(WorkspaceBackupError);
    const legacy = { ...createValidBackup(), version: 6 };
    expect(parseWorkspaceBackup(JSON.stringify(legacy)).version).toBe(WORKSPACE_BACKUP_VERSION);
  });

  it("backs up local and full-section proposals independently and rejects a full proposal in the local slot", async () => {
    const backup = createValidBackup();
    const full: CreativeRun = { id: "full", worldId: "world-1", manuscriptId: "m", nodeId: "n", createdAt: "", baselineContent: "Original chapter", baselineStatus: "draft", context: { text: "Facts", sources: [], fingerprint: "f" }, candidate: "Full revised chapter", audit: "Full findings" };
    const local = { ...full, id: "local", selection: { from: 1, to: 9, content: "Original chapter" }, selectedRevision: "New", audit: "Local findings" };
    backup.data.manuscripts.items = [{ id: "m", worldId: "world-1", title: "Novel", synopsis: "", status: "drafting", targetWordCount: null, createdAt: "", updatedAt: "" }];
    backup.data.manuscripts.nodes = [{ id: "n", manuscriptId: "m", parentId: null, kind: "chapter", title: "First", synopsis: "", content: "Original chapter", order: 0, status: "draft", povEntryId: null, characterEntryIds: [], locationEntryIds: [], timelineItemIds: [], createdAt: "", updatedAt: "", creativeRun: full, selectionRun: local }];
    restoreWorkspaceSnapshot(parseWorkspaceBackup(JSON.stringify(backup)));
    const snapshot = await createWorkspaceSnapshot();
    expect(snapshot.data.manuscripts.nodes[0].creativeRun).toEqual(full);
    expect(snapshot.data.manuscripts.nodes[0].selectionRun).toEqual(local);
    backup.data.manuscripts.nodes[0].selectionRun = full;
    expect(() => parseWorkspaceBackup(JSON.stringify(backup))).toThrow(WorkspaceBackupError);
  });

  it("remaps image references in both accepted creative content and its recovery record", () => {
    const backup = createValidBackup();
    const image = createEntryDocument({ type: "doc", content: [{ type: "assetImage", attrs: { assetId: "asset-1", alt: "Harbor" } }] });
    const run: CreativeRun = { id: "r", worldId: "w", manuscriptId: "m", nodeId: "n", createdAt: "", baselineContent: image, baselineStatus: "draft", acceptedContent: image, acceptedAt: "2026-01-01", candidate: "![Harbor](world-studio-asset://asset-1)", auditedCandidate: "![Harbor](world-studio-asset://asset-1)", context: { text: "", sources: [], fingerprint: "" } };
    run.passages = [{ index: 0, markdown: "![Harbor](world-studio-asset://asset-1)" }];
    backup.data.manuscripts.nodes = [{ id: "n", content: image, creativeRun: run } as typeof backup.data.manuscripts.nodes[number]];
    backup.data.assetLibrary.items = [{ id: "asset-1", name: "Image", mediaType: "image/png", kind: "image", size: 1, tags: [], createdAt: "", updatedAt: "" }];
    const imported = isolateWorkspaceResources(backup, new Set(), new Set(["asset-1"]));
    const restored = imported.data.manuscripts.nodes[0];
    expect(restored.creativeRun?.acceptedContent).toBe(restored.content);
    expect(restored.creativeRun?.baselineContent).toBe(restored.content);
    expect(restored.creativeRun?.candidate).toContain(imported.data.assetLibrary.items[0].id);
    expect(restored.creativeRun?.candidate).toBe(restored.creativeRun?.auditedCandidate);
    expect(restored.creativeRun?.passages?.[0].markdown).toBe(restored.creativeRun?.candidate);
    delete run.passages;
    run.selection = { from: 0, to: 1, content: image };
    run.selectedRevision = run.candidate;
    const scoped = isolateWorkspaceResources(backup, new Set(), new Set(["asset-1"])).data.manuscripts.nodes[0].creativeRun!;
    expect(scoped.selection?.content).toBe(scoped.baselineContent);
    expect(scoped.selectedRevision).toBe(scoped.candidate);
    expect(scoped.selection).toMatchObject({ from: 0, to: 1 });
    backup.data.manuscripts.nodes[0].selectionRun = structuredClone(run);
    delete backup.data.manuscripts.nodes[0].creativeRun;
    const local = isolateWorkspaceResources(backup, new Set(), new Set(["asset-1"])).data.manuscripts.nodes[0].selectionRun!;
    expect(local.selection?.content).toBe(local.baselineContent);
    expect(local.selectedRevision).toBe(local.candidate);
    expect(local.acceptedContent).toBe(local.baselineContent);
  });
  it("preserves interactive card metadata and remaps its layers on cross-world import", () => {
    const backup = createValidBackup();
    const card = { ...parseRuicConfig(JSON.stringify({ title: "Archivist", assets: { subject: "subject.png", background: "background.png", text: "text.png" } })).card, layers: { subject: "asset-1", background: "asset-1", text: "asset-1" } };
    backup.data.entries[0].media = { holographicCard: card };
    backup.data.assetLibrary.items = [{ id: "asset-1", name: "Layer", mediaType: "image/png", kind: "image", size: 1, tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" }];
    backup.data.assetLibrary.files = [{ assetId: "asset-1", type: "image/png", dataUrl: "data:image/png;base64,AA==" }];
    expect(parseWorkspaceBackup(JSON.stringify(backup)).data.entries[0].media?.holographicCard).toEqual(card);
    const isolated = isolateWorkspaceResources(backup, new Set(), new Set(["asset-1"]));
    expect(Object.values(isolated.data.entries[0].media!.holographicCard!.layers)).toEqual(Array(3).fill(isolated.data.assetLibrary.items[0].id));
    expect(parseWorkspaceBackup(JSON.stringify(isolated)).data.entries[0].media?.holographicCard?.title).toBe("Archivist");
    const missingLayerBackup = structuredClone(backup);
    missingLayerBackup.data.entries[0].media!.holographicCard!.layers.subject = "missing";
    expectBackupError(() => parseWorkspaceBackup(JSON.stringify(missingLayerBackup)), "invalid-data");
    expect(sanitizeWorkspaceData(missingLayerBackup.data).entries[0].media?.holographicCard).toBeUndefined();
    backup.data.entries[0].media!.holographicCard!.parameters.foil = Infinity;
    expectBackupError(() => parseWorkspaceBackup(JSON.stringify(backup)), "invalid-data");
  });
  it("isolates imported files that are still referenced by another world", () => {
    const backup = createValidBackup();
    backup.storage = "portable";
    backup.data.atlas.images = [{ mapId: "map-1", name: "Map", type: "image/png", dataUrl: "data:image/png;base64,AA==" }];
    backup.data.assetLibrary.items = [{ id: "asset-1", name: "Image", mediaType: "image/png", kind: "image", size: 1, tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" }];
    backup.data.assetLibrary.files = [{ assetId: "asset-1", type: "image/png", dataUrl: "data:image/png;base64,AA==" }];
    backup.data.entries[0].media = { primaryAssetId: "asset-1", galleryAssetIds: ["asset-1"] };
    backup.data.entries[0].content = JSON.stringify({
      format: "tiptap", version: 1,
      document: { type: "doc", content: [
        { type: "paragraph", content: [{ type: "text", text: "asset-1 is a note." }] },
        { type: "assetImage", attrs: { assetId: "asset-1" } },
      ] },
      html: '<p>asset-1 is a note.</p><figure data-asset-id="asset-1"></figure>',
    });
    backup.data.revisions = [{ id: "revision-1", entryId: "entry-1", content: '<figure data-asset-id="asset-1"></figure>', createdAt: "2026-01-01" }];
    backup.data.manuscripts.nodes = [{
      id: "chapter-1", manuscriptId: "manuscript-1", parentId: null, kind: "chapter", title: "Chapter", synopsis: "",
      content: '<figure data-asset-id="asset-1"></figure>', order: 0, status: "draft", povEntryId: null,
      characterEntryIds: [], locationEntryIds: [], timelineItemIds: [], createdAt: "2026-01-01", updatedAt: "2026-01-01",
    }];

    const isolated = isolateWorkspaceResources(backup, new Set(["map-1"]), new Set(["asset-1"]));
    const newMapId = isolated.data.atlas.maps[0].id;
    const newAssetId = isolated.data.assetLibrary.items[0].id;
    expect(newMapId).not.toBe("map-1");
    expect(newAssetId).not.toBe("asset-1");
    expect(isolated.data.atlas.activeMapId).toBe(newMapId);
    expect(isolated.data.atlas.layers[0].mapId).toBe(newMapId);
    expect(isolated.data.atlas.images[0].mapId).toBe(newMapId);
    expect(isolated.data.assetLibrary.files[0].assetId).toBe(newAssetId);
    expect(isolated.data.entries[0].media?.primaryAssetId).toBe(newAssetId);
    expect(isolated.data.entries[0].content).toContain(newAssetId);
    const content = JSON.parse(isolated.data.entries[0].content);
    expect(content.document.content[0].content[0].text).toBe("asset-1 is a note.");
    expect(content.document.content[1].attrs.assetId).toBe(newAssetId);
    expect(content.html).toContain(`data-asset-id="${newAssetId}"`);
    expect(isolated.data.revisions[0].content).toContain(newAssetId);
    expect(isolated.data.manuscripts.nodes[0].content).toContain(newAssetId);
    expect(backup.data.atlas.maps[0].id).toBe("map-1");
    expect(isolated.data.manuscripts.nodes[0].content).not.toContain('data-asset-id="asset-1"');
  });
  it("isolates a colliding map without an image", () => {
    const backup = createValidBackup();
    const isolated = isolateWorkspaceResources(backup, new Set(["map-1"]), new Set());
    expect(isolated.data.atlas.maps[0].id).not.toBe("map-1");
    expect(isolated.data.atlas.layers[0].mapId).toBe(isolated.data.atlas.maps[0].id);
    expect(parseWorkspaceBackup(JSON.stringify(isolated)).data.atlas.activeMapId).toBe(isolated.data.atlas.maps[0].id);
  });
  it("accepts a valid, referentially consistent backup", () => {
    const parsed = parseWorkspaceBackup(JSON.stringify(createValidBackup()));
    expect(parsed.data.entries).toHaveLength(1);
    expect(parsed.data.atlas.activeMapId).toBe("map-1");
  });

  it("rejects malformed JSON and unsupported versions", () => {
    expectBackupError(() => parseWorkspaceBackup("{"), "invalid-json");

    const backup = { ...createValidBackup(), version: 99 };
    expectBackupError(
      () => parseWorkspaceBackup(JSON.stringify(backup)),
      "unsupported-version",
    );
  });

  it("migrates version 1 backups without an asset library", () => {
    const legacy = JSON.parse(
      JSON.stringify(createValidBackup()),
    ) as Record<string, unknown> & {
      data: Record<string, unknown>;
    };
    legacy.version = 1;
    delete legacy.data.assetLibrary;
    delete legacy.data.canvas;
    delete legacy.data.world;

    const parsed = parseWorkspaceBackup(JSON.stringify(legacy));

    expect(parsed.version).toBe(WORKSPACE_BACKUP_VERSION);
    expect(parsed.data.assetLibrary).toEqual({ items: [], files: [] });
    expect(parsed.data.canvas).toEqual({
      cards: [],
      connections: [],
      viewport: { zoom: 1 },
    });
    expect(parsed.data.world.name).toBe("Untitled World");
  });

  it("migrates version 2 backups without a canvas", () => {
    const legacy = JSON.parse(
      JSON.stringify(createValidBackup()),
    ) as Record<string, unknown> & {
      data: Record<string, unknown>;
    };
    legacy.version = 2;
    delete legacy.data.canvas;
    delete legacy.data.world;

    const parsed = parseWorkspaceBackup(JSON.stringify(legacy));

    expect(parsed.version).toBe(WORKSPACE_BACKUP_VERSION);
    expect(parsed.data.canvas.cards).toEqual([]);
    expect(parsed.data.world.name).toBe("Untitled World");
  });

  it("migrates version 3 backups without world metadata", () => {
    const legacy = JSON.parse(
      JSON.stringify(createValidBackup()),
    ) as Record<string, unknown> & {
      data: Record<string, unknown>;
    };
    legacy.version = 3;
    delete legacy.data.world;

    const parsed = parseWorkspaceBackup(JSON.stringify(legacy));

    expect(parsed.version).toBe(WORKSPACE_BACKUP_VERSION);
    expect(parsed.data.world.name).toBe("Untitled World");
  });

  it("migrates version 4 backups without revision history", () => {
    const legacy = JSON.parse(
      JSON.stringify(createValidBackup()),
    ) as Record<string, unknown> & {
      data: Record<string, unknown>;
    };
    legacy.version = 4;
    delete legacy.data.revisions;

    const parsed = parseWorkspaceBackup(JSON.stringify(legacy));

    expect(parsed.version).toBe(WORKSPACE_BACKUP_VERSION);
    expect(parsed.data.revisions).toEqual([]);
  });

  it("rejects duplicate entity IDs", () => {
    const backup = createValidBackup();
    backup.data.entries.push({ ...backup.data.entries[0] });
    expectBackupError(
      () => parseWorkspaceBackup(JSON.stringify(backup)),
      "invalid-data",
    );
  });

  it("rejects orphaned relationships", () => {
    const backup = createValidBackup();
    backup.data.relationships.push({
      id: "relationship-1",
      sourceEntryId: "entry-1",
      targetEntryId: "missing-entry",
      type: "Allied with",
      inverseLabel: "Allied with",
      direction: "mutual",
      strength: null,
      status: "current",
      startYear: null,
      endYear: null,
      description: "",
      tags: [],
    });
    expectBackupError(
      () => parseWorkspaceBackup(JSON.stringify(backup)),
      "invalid-data",
    );
  });

  it("rejects markers assigned to a layer from another map", () => {
    const backup = createValidBackup();
    backup.data.atlas.maps.push({
      ...backup.data.atlas.maps[0],
      id: "map-2",
      name: "Second Map",
    });
    backup.data.atlas.markers.push({
      id: "marker-1",
      mapId: "map-2",
      layerId: "layer-1",
      entryIds: ["entry-1"],
      title: "Wrong layer",
      description: "",
      category: "Settlement",
      x: 50,
      y: 50,
      color: "#986e36",
      size: "Medium",
      startYear: null,
      endYear: null,
    });
    expectBackupError(
      () => parseWorkspaceBackup(JSON.stringify(backup)),
      "invalid-data",
    );
  });

  it("rejects asset metadata without its binary file", () => {
    const backup = createValidBackup();
    backup.data.assetLibrary.items.push({
      id: "asset-1",
      name: "portrait.png",
      mediaType: "image/png",
      kind: "image",
      size: 10,
      tags: [],
      createdAt: "2026-07-14T00:00:00.000Z",
      updatedAt: "2026-07-14T00:00:00.000Z",
    });

    expectBackupError(
      () => parseWorkspaceBackup(JSON.stringify(backup)),
      "invalid-data",
    );
  });

  it("preserves asset metadata in internal snapshots that use IndexedDB files", () => {
    const snapshot = createValidBackup();
    snapshot.storage = "snapshot";
    snapshot.data.assetLibrary.items.push({
      id: "asset-1",
      name: "portrait.png",
      mediaType: "image/png",
      kind: "image",
      size: 10,
      tags: ["portrait"],
      createdAt: "2026-07-14T00:00:00.000Z",
      updatedAt: "2026-07-14T00:00:00.000Z",
    });

    const parsed = parseWorkspaceBackup(JSON.stringify(snapshot));

    expect(parsed.data.assetLibrary.items).toHaveLength(1);
    expect(parsed.data.assetLibrary.files).toEqual([]);
  });

  it("rejects canvas connections to missing cards", () => {
    const backup = createValidBackup();
    backup.data.canvas.cards.push({
      id: "note-1",
      kind: "note",
      x: 100,
      y: 100,
      color: "parchment",
      title: "Question",
      body: "Who opened the gate?",
      createdAt: "2026-07-14T00:00:00.000Z",
      updatedAt: "2026-07-14T00:00:00.000Z",
    });
    backup.data.canvas.connections.push({
      id: "connection-1",
      fromCardId: "note-1",
      toCardId: "missing-card",
      createdAt: "2026-07-14T00:00:00.000Z",
    });

    expectBackupError(
      () => parseWorkspaceBackup(JSON.stringify(backup)),
      "invalid-data",
    );
  });
});

describe("sanitizeWorkspaceData", () => {
  it("removes legacy orphaned references before export", () => {
    const backup = createValidBackup();
    backup.data.relationships.push({
      id: "relationship-1",
      sourceEntryId: "entry-1",
      targetEntryId: "missing-entry",
      type: "Allied with",
      inverseLabel: "Allied with",
      direction: "mutual",
      strength: null,
      status: "current",
      startYear: null,
      endYear: null,
      description: "",
      tags: [],
    });
    backup.data.timeline.items.push({
      id: "timeline-1",
      entryId: "missing-entry",
      title: "Missing event",
      startYear: 1,
      endYear: null,
      description: "",
      color: null,
    });
    backup.data.atlas.markers.push({
      id: "marker-1",
      mapId: "map-1",
      layerId: "layer-1",
      entryIds: ["entry-1", "missing-entry"],
      title: "Archive",
      description: "",
      category: "Landmark",
      x: 50,
      y: 50,
      color: "#986e36",
      size: "Medium",
      startYear: null,
      endYear: null,
    });

    const sanitized = sanitizeWorkspaceData(backup.data);

    expect(sanitized.relationships).toEqual([]);
    expect(sanitized.timeline.items).toEqual([]);
    expect(sanitized.atlas.markers[0].entryIds).toEqual(["entry-1"]);
  });

  it("round-trips and isolates generatedMaps, map historical snapshots, and timeline preview images", () => {
    const backup = createValidBackup();
    backup.data.atlas.maps[0].kind = "generated";
    backup.data.atlas.maps[0].viewStyle = "hybrid";
    backup.data.atlas.generatedMaps = {
      "map-1": {
        config: {
          seed: "s1",
          template: "continents",
          heightSource: "hybrid",
          width: 1600,
          height: 900,
          cellsDesired: 1200,
          landRatio: 0.38,
          continentScale: 1,
          warpStrength: 1,
          edgeSea: 0.35,
          islands: 1,
          coastErosionAmp: 36,
          stateCount: 5,
          averageCellsPerProvince: 34,
          temperatureOffset: 0,
          precipitation: 100,
          locale: "zh-CN",
        },
        width: 1600,
        height: 900,
        provinces: [],
        rivers: [],
        baseStates: [],
        baseProvinces: {},
        baseWars: [],
      },
    };
    backup.data.atlas.snapshots = [
      {
        id: "snap-1",
        mapId: "map-1",
        timelineItemId: "tl-1",
        year: 10,
        title: "War Outbreak",
        summary: "Frontline clash",
        states: [],
        provinces: {},
        wars: [],
        previewDataUrl: "data:image/png;base64,AA==",
        updatedAt: "2026-07-14T00:00:00.000Z",
      },
    ];
    backup.data.atlas.activeSnapshotByMap = { "map-1": "snap-1" };
    backup.data.timeline.items.push({
      id: "tl-1",
      entryId: null,
      title: "War Outbreak",
      startYear: 10,
      endYear: null,
      description: "",
      color: null,
      mapId: "map-1",
      mapSnapshotId: "snap-1",
      previewImageDataUrl: "data:image/png;base64,AA==",
    });

    const parsed = parseWorkspaceBackup(JSON.stringify(backup));
    expect(parsed.data.atlas.snapshots?.length).toBe(1);
    expect(parsed.data.timeline.items[0].previewImageDataUrl).toBe("data:image/png;base64,AA==");

    const isolated = isolateWorkspaceResources(parsed, new Set(["map-1"]), new Set());
    const remappedId = isolated.data.atlas.maps[0].id;
    expect(remappedId).not.toBe("map-1");
    expect(isolated.data.atlas.generatedMaps?.[remappedId]).toBeDefined();
    expect(isolated.data.atlas.snapshots?.[0].mapId).toBe(remappedId);
    expect(isolated.data.atlas.activeSnapshotByMap?.[remappedId]).toBe("snap-1");
    expect(isolated.data.timeline.items[0].mapId).toBe(remappedId);
  });
});
