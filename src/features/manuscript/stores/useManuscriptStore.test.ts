import { beforeEach, describe, expect, it } from "vitest";
import { useManuscriptStore } from "./useManuscriptStore";

describe("manuscript store", () => {
  beforeEach(() => useManuscriptStore.setState({ manuscripts: [], nodes: [], activeManuscriptId: "", activeManuscriptByWorld: {}, activeNodeByManuscript: {} }));
  it("creates an optional volume, chapter, and scene hierarchy", () => {
    const store = useManuscriptStore.getState();
    const manuscriptId = store.createManuscript("world-1", "Novel");
    const volumeId = useManuscriptStore.getState().createNode(manuscriptId, null, "volume", "Volume I");
    const chapterId = useManuscriptStore.getState().createNode(manuscriptId, volumeId, "chapter", "Chapter 1");
    useManuscriptStore.getState().createNode(manuscriptId, chapterId, "scene", "Scene 1");
    expect(useManuscriptStore.getState().nodes.map((node) => node.kind)).toEqual(["volume", "chapter", "scene"]);
  });
  it("deletes a branch with all descendants", () => {
    const manuscriptId = useManuscriptStore.getState().createManuscript("world-1", "Novel");
    const chapterId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Chapter 1");
    useManuscriptStore.getState().createNode(manuscriptId, chapterId, "scene", "Scene 1");
    useManuscriptStore.getState().deleteNode(chapterId);
    expect(useManuscriptStore.getState().nodes).toHaveLength(0);
  });
  it("moves a node only among siblings", () => {
    const manuscriptId = useManuscriptStore.getState().createManuscript("world-1", "Novel");
    const firstId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "First");
    const secondId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Second");
    useManuscriptStore.getState().moveNode(secondId, -1);
    const ordered = [...useManuscriptStore.getState().nodes].sort((a, b) => a.order - b.order);
    expect(ordered.map((node) => node.id)).toEqual([secondId, firstId]);
  });
  it("appends after existing chapters following deletion and can move the new chapter", () => {
    const store = useManuscriptStore.getState();
    const manuscriptId = store.createManuscript("world-1", "Novel");
    const first = store.createNode(manuscriptId, null, "chapter", "First");
    const middle = store.createNode(manuscriptId, null, "chapter", "Middle");
    const last = store.createNode(manuscriptId, null, "chapter", "Last");
    store.deleteNode(middle);
    const added = store.createNode(manuscriptId, null, "chapter", "Added");
    expect(new Set(useManuscriptStore.getState().nodes.map((node) => node.order)).size).toBe(3);
    store.moveNode(added, -1);
    expect([...useManuscriptStore.getState().nodes].sort((a, b) => a.order - b.order).map((node) => node.id)).toEqual([first, added, last]);
  });
  it("repairs tied historical ordering while moving chapters", () => {
    const store = useManuscriptStore.getState();
    const manuscriptId = store.createManuscript("world-1", "Novel");
    const first = store.createNode(manuscriptId, null, "chapter", "First");
    const second = store.createNode(manuscriptId, null, "chapter", "Second");
    useManuscriptStore.setState({ nodes: useManuscriptStore.getState().nodes.map((node) => ({ ...node, order: 1 })) });
    store.moveNode(second, -1);
    expect([...useManuscriptStore.getState().nodes].sort((a, b) => a.order - b.order).map((node) => node.id)).toEqual([second, first]);
  });
  it("rejects missing manuscripts and parents from another manuscript before creating content", () => {
    const store = useManuscriptStore.getState();
    const first = store.createManuscript("world-1", "First");
    const second = store.createManuscript("world-1", "Second");
    const chapter = store.createNode(first, null, "chapter", "Chapter");
    expect(() => store.createNode(second, chapter, "scene", "Hidden scene")).toThrow();
    expect(() => store.createNode(first, "deleted-parent", "scene", "Orphan")).toThrow();
    expect(() => store.createNode("missing", null, "chapter", "Orphan")).toThrow();
    expect(useManuscriptStore.getState().nodes).toHaveLength(1);
  });
  it("restores a deleted branch", () => {
    const manuscriptId = useManuscriptStore.getState().createManuscript("world-1", "Novel");
    const chapterId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Chapter");
    useManuscriptStore.getState().createNode(manuscriptId, chapterId, "scene", "Scene");
    const branch = [...useManuscriptStore.getState().nodes];
    useManuscriptStore.getState().deleteNode(chapterId);
    useManuscriptStore.getState().restoreNodes(branch);
    expect(useManuscriptStore.getState().nodes).toHaveLength(2);
    expect(useManuscriptStore.getState().activeNodeByManuscript[manuscriptId]).toBe(chapterId);
  });
  it("restores parents before children even when the snapshot is in child order", () => {
    const store = useManuscriptStore.getState();
    const manuscriptId = store.createManuscript("world-1", "Novel");
    const chapterId = store.createNode(manuscriptId, null, "chapter", "Chapter");
    store.createNode(manuscriptId, chapterId, "scene", "Scene");
    const branch = [...useManuscriptStore.getState().nodes].reverse();
    store.deleteNode(chapterId);
    store.restoreNodes(branch);
    expect(useManuscriptStore.getState().nodes).toHaveLength(2);
    expect(useManuscriptStore.getState().activeNodeByManuscript[manuscriptId]).toBe(chapterId);
  });
  it("does not resurrect orphan nodes when their parent or manuscript was subsequently deleted", () => {
    const store = useManuscriptStore.getState();
    const manuscriptId = store.createManuscript("world-1", "Novel");
    const chapterId = store.createNode(manuscriptId, null, "chapter", "Chapter");
    const sceneId = store.createNode(manuscriptId, chapterId, "scene", "Scene");
    const branch = [...useManuscriptStore.getState().nodes];
    store.deleteNode(chapterId);
    store.restoreNodes(branch.filter((node) => node.id === sceneId));
    expect(useManuscriptStore.getState().nodes).toHaveLength(0);
    store.deleteManuscript(manuscriptId);
    store.restoreNodes(branch);
    expect(useManuscriptStore.getState().nodes).toHaveLength(0);
    expect(useManuscriptStore.getState().activeNodeByManuscript[manuscriptId]).toBeUndefined();
  });
  it("reorders a dragged node before a sibling", () => {
    const manuscriptId = useManuscriptStore.getState().createManuscript("world-1", "Novel");
    const firstId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "First");
    const secondId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Second");
    const thirdId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Third");
    useManuscriptStore.getState().reorderNode(thirdId, firstId);
    const ordered = [...useManuscriptStore.getState().nodes].sort((a, b) => a.order - b.order);
    expect(ordered.map((node) => node.id)).toEqual([thirdId, firstId, secondId]);
  });
  it("deletes a manuscript and all of its nodes", () => {
    const manuscriptId = useManuscriptStore.getState().createManuscript("world-1", "Novel");
    useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Chapter");
    useManuscriptStore.getState().deleteManuscript(manuscriptId);
    expect(useManuscriptStore.getState().manuscripts).toHaveLength(0);
    expect(useManuscriptStore.getState().nodes).toHaveLength(0);
    expect(useManuscriptStore.getState().activeNodeByManuscript[manuscriptId]).toBeUndefined();
  });
  it("renames a manuscript without changing its nodes", () => {
    const manuscriptId = useManuscriptStore.getState().createManuscript("world-1", "Old title");
    const chapterId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Chapter");
    useManuscriptStore.getState().updateManuscript(manuscriptId, { title: "New title" });
    expect(useManuscriptStore.getState().manuscripts[0].title).toBe("New title");
    expect(useManuscriptStore.getState().nodes[0].id).toBe(chapterId);
  });
  it("updates only the edited chapter's word count", () => {
    const manuscriptId = useManuscriptStore.getState().createManuscript("world-1", "Novel");
    const firstId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "First");
    const secondId = useManuscriptStore.getState().createNode(manuscriptId, null, "chapter", "Second");
    useManuscriptStore.getState().updateNode(firstId, { content: "<p>Hello 世界</p>" });
    const nodes = useManuscriptStore.getState().nodes;
    expect(nodes.find((node) => node.id === firstId)?.wordCount).toBe(3);
    expect(nodes.find((node) => node.id === secondId)?.wordCount).toBe(0);
  });
  it("supports multiple shared worlds per manuscript and node world bindings", () => {
    const store = useManuscriptStore.getState();
    const m1 = store.createManuscript("w1", "Multiverse Saga", "", ["w2"]);
    const m2 = store.createManuscript("w3", "Side Story");
    useManuscriptStore.getState().linkWorldToManuscript(m2, "w1");
    expect(useManuscriptStore.getState().manuscripts.find((item) => item.id === m1)?.worldIds).toEqual(["w1", "w2"]);
    expect(useManuscriptStore.getState().manuscripts.find((item) => item.id === m2)?.worldIds).toEqual(["w3", "w1"]);

    const ch1 = useManuscriptStore.getState().createNode(m1, null, "chapter", "Realm Arc");
    useManuscriptStore.getState().updateNode(ch1, { worldId: "w2" });
    expect(useManuscriptStore.getState().nodes.find((node) => node.id === ch1)?.worldId).toBe("w2");

    useManuscriptStore.getState().unlinkWorldFromManuscript(m1, "w2");
    expect(useManuscriptStore.getState().manuscripts.find((item) => item.id === m1)?.worldIds).toEqual(["w1"]);
    expect(useManuscriptStore.getState().nodes.find((node) => node.id === ch1)?.worldId).toBeNull();

    useManuscriptStore.getState().removeWorldFromAllManuscripts("w1");
    expect(useManuscriptStore.getState().manuscripts.find((item) => item.id === m2)?.worldIds).toEqual(["w3"]);
  });
});
