import { describe, expect, it } from "vitest";
import { indexedDbStateStorage, readRecord, STORE_STATE, writeRecord } from "../../../shared/storage/database";
import { normalizedManuscriptStateStorage } from "./normalizedManuscriptStateStorage";

describe("normalized manuscript state storage", () => {
  it("separates older selection proposals and preserves both proposal scopes on reload", async () => {
    const name = "selection-run-migration-test";
    const local = { id: "local", nodeId: "selection-chapter", manuscriptId: "selection-work", worldId: "w", createdAt: "", baselineContent: "Original", baselineStatus: "draft", context: { text: "Facts", sources: [], fingerprint: "f" }, selection: { from: 1, to: 4, content: "Original" }, selectedRevision: "New" };
    const envelope = { state: { manuscripts: [{ id: local.manuscriptId }], nodes: [{ id: local.nodeId, manuscriptId: local.manuscriptId, content: "Original", creativeRun: local }] }, version: 1 };
    await indexedDbStateStorage.setItem(name, JSON.stringify(envelope));
    const migrated = JSON.parse((await normalizedManuscriptStateStorage.getItem(name))!);
    expect(migrated.state.nodes[0].creativeRun).toBeUndefined();
    expect(migrated.state.nodes[0].selectionRun).toEqual(local);
    const full = { ...local, id: "full", selection: undefined, selectedRevision: undefined, candidate: "Full chapter" };
    migrated.state.nodes[0].creativeRun = full;
    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(migrated));
    const restored = JSON.parse((await normalizedManuscriptStateStorage.getItem(name))!).state.nodes[0];
    expect(restored.selectionRun).toEqual(local);
    expect(restored.creativeRun.candidate).toBe("Full chapter");
    migrated.state.nodes = [];
    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(migrated));
  });

  it("moves standalone legacy selection records to the local slot before deleting the old record", async () => {
    const name = "standalone-selection-run-test";
    const run = { id: "r", nodeId: "standalone-local", manuscriptId: "work", worldId: "w", createdAt: "", baselineContent: "Original", baselineStatus: "draft", context: { text: "", sources: [], fingerprint: "f" }, passages: [{ index: 0, markdown: "New" }] };
    await indexedDbStateStorage.setItem(name, JSON.stringify({ state: { manuscripts: [{ id: "work" }], nodes: [{ id: run.nodeId, manuscriptId: "work", content: "Original" }] } }));
    await writeRecord(STORE_STATE, `world-studio.creative-run.${run.nodeId}`, run);
    const migrated = JSON.parse((await normalizedManuscriptStateStorage.getItem(name))!);
    expect(migrated.state.nodes[0].selectionRun).toEqual(run);
    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(migrated));
    expect(await readRecord(STORE_STATE, `world-studio.creative-run.${run.nodeId}`)).toBeUndefined();
    migrated.state.nodes = [];
    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(migrated));
  });
  it("migrates legacy creative records and retains edits and recovery data with the chapter", async () => {
    const name = "creative-run-migration-test";
    const run = { id: "run-migrate", nodeId: "chapter-migrate", manuscriptId: "work-migrate", worldId: "world-old", createdAt: "", baselineContent: "Original", baselineStatus: "draft", context: { text: "Facts", sources: [], fingerprint: "old" }, draft: "Candidate", audit: "Old review", candidate: "Author edited candidate" };
    const envelope = { state: { manuscripts: [{ id: run.manuscriptId }], nodes: [{ id: run.nodeId, manuscriptId: run.manuscriptId, content: "Original" }] }, version: 1 };
    await indexedDbStateStorage.setItem(name, JSON.stringify(envelope));
    await writeRecord(STORE_STATE, `world-studio.creative-run.${run.nodeId}`, run);
    const migrated = JSON.parse((await normalizedManuscriptStateStorage.getItem(name))!);
    expect(migrated.state.nodes[0].creativeRun).toEqual(run);
    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(migrated));
    expect(await readRecord(STORE_STATE, `world-studio.creative-run.${run.nodeId}`)).toBeUndefined();
    expect(JSON.parse((await normalizedManuscriptStateStorage.getItem(name))!).state.nodes[0].creativeRun).toEqual(run);
    migrated.state.nodes = [];
    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(migrated));
    expect(JSON.parse((await normalizedManuscriptStateStorage.getItem(name))!).state.nodes).toEqual([]);
  });
  it("reads legacy state and writes changed chapters as separate records", async () => {
    const name = "normalized-manuscript-storage-test";
    const legacy = {
      state: {
        manuscripts: [{ id: "work-z", title: "Novel" }, { id: "work-a", title: "Second novel" }],
        nodes: [{ id: "chapter-z", manuscriptId: "work-z", content: "<p>First</p>" }, { id: "chapter-a", manuscriptId: "work-a", content: "<p>Second</p>" }],
        activeManuscriptByWorld: { "world-a": "work-z" },
      },
      version: 1,
    };
    await indexedDbStateStorage.setItem(name, JSON.stringify(legacy));
    expect(JSON.parse((await normalizedManuscriptStateStorage.getItem(name)) ?? "null").state.nodes).toHaveLength(2);

    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(legacy));
    const storedEnvelope = JSON.parse((await indexedDbStateStorage.getItem(name)) ?? "null");
    expect(storedEnvelope.state.nodes).toEqual([]);
    expect(storedEnvelope.state._nodeIds).toEqual(["chapter-z", "chapter-a"]);
    const restored = JSON.parse((await normalizedManuscriptStateStorage.getItem(name)) ?? "null");
    expect(restored.state.manuscripts.map((item: { id: string }) => item.id)).toEqual(["work-z", "work-a"]);
    expect(restored.state.nodes.map((item: { id: string }) => item.id)).toEqual(["chapter-z", "chapter-a"]);
    expect(restored.state.nodes[0].wordCount).toBe(1);

    const edited = structuredClone(legacy);
    edited.state.nodes[0].content = "<p>Latest</p>";
    await normalizedManuscriptStateStorage.setItem(name, JSON.stringify(edited));
    expect(JSON.parse((await normalizedManuscriptStateStorage.getItem(name)) ?? "null").state.nodes[0].content).toBe("<p>Latest</p>");
  });
});
