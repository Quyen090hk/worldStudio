import { describe, expect, it } from "vitest";
import { getActiveManuscript, getManuscriptWorldIds, resolveNodeWorldId } from "./manuscriptWorlds";
import type { Manuscript, ManuscriptNode } from "./types";

const baseTimestamp = "2026-01-01T00:00:00.000Z";

/** 构造测试用书稿对象。 */
function makeManuscript(id: string, worldId: string, worldIds?: string[]): Manuscript {
  return {
    id,
    worldId,
    ...(worldIds ? { worldIds } : {}),
    title: id,
    synopsis: "",
    status: "planning",
    targetWordCount: null,
    createdAt: baseTimestamp,
    updatedAt: baseTimestamp,
  };
}

/** 构造测试用大纲节点对象。 */
function makeNode(
  id: string,
  kind: ManuscriptNode["kind"],
  parentId: string | null,
  worldId?: string | null,
): ManuscriptNode {
  return {
    id,
    manuscriptId: "m1",
    parentId,
    kind,
    ...(worldId !== undefined ? { worldId } : {}),
    title: id,
    synopsis: "",
    content: "",
    order: 0,
    status: "idea",
    povEntryId: null,
    characterEntryIds: [],
    locationEntryIds: [],
    timelineItemIds: [],
    createdAt: baseTimestamp,
    updatedAt: baseTimestamp,
  };
}

describe("manuscriptWorlds", () => {
  it("normalizes and deduplicates worldIds while preserving legacy worldId", () => {
    expect(getManuscriptWorldIds(makeManuscript("m1", "w1"))).toEqual(["w1"]);
    expect(getManuscriptWorldIds(makeManuscript("m2", "w1", ["w2", "w1", "w3"]))).toEqual(["w2", "w1", "w3"]);
    expect(getManuscriptWorldIds(makeManuscript("m3", "", ["w2"]))).toEqual(["w2"]);
  });

  it("resolves direct node worldId or inherits from ancestor volume/chapter", () => {
    const volume = makeNode("v1", "volume", null, "w-realm");
    const chapterInherited = makeNode("c1", "chapter", "v1", null);
    const sceneInherited = makeNode("s1", "scene", "c1");
    const chapterOverride = makeNode("c2", "chapter", "v1", "w-void");
    const sceneOverride = makeNode("s2", "scene", "c2");
    const nodes = [volume, chapterInherited, sceneInherited, chapterOverride, sceneOverride];

    expect(resolveNodeWorldId(volume, nodes)).toBe("w-realm");
    expect(resolveNodeWorldId(chapterInherited, nodes)).toBe("w-realm");
    expect(resolveNodeWorldId(sceneInherited, nodes)).toBe("w-realm");
    expect(resolveNodeWorldId(chapterOverride, nodes)).toBe("w-void");
    expect(resolveNodeWorldId(sceneOverride, nodes)).toBe("w-void");
  });

  it("prefers explicit activeManuscriptId, then world lookup, then shared containment", () => {
    const m1 = makeManuscript("m1", "w1", ["w1", "w2"]);
    const m2 = makeManuscript("m2", "w3", ["w3", "w2"]);
    expect(getActiveManuscript([m1, m2], "m2", { w1: "m1" }, "w1")?.id).toBe("m2");
    expect(getActiveManuscript([m1, m2], "missing", {}, "w3")?.id).toBe("m2");
    expect(getActiveManuscript([m1, m2], "", {}, "w2")?.id).toBe("m1");
  });
});
