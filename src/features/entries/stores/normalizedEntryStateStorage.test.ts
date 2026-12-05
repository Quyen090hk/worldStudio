import { describe, expect, it } from "vitest";

import { normalizedEntryStateStorage } from "./normalizedEntryStateStorage";

describe("normalized entry state storage", () => {
  it("reconstructs entry arrays stored as individual records", async () => {
    const name = "normalized-entry-storage-test";
    const envelope = {
      state: {
        entries: [
          { id: "entry-z", title: "Z", type: "Character", summary: "", tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" },
          { id: "entry-a", title: "A", type: "Character", summary: "", tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        ],
        revisions: [
          { id: "revision-z", entryId: "entry-z", content: "<p>Z</p>", createdAt: "2026-01-01" },
          { id: "revision-a", entryId: "entry-a", content: "<p>A</p>", createdAt: "2026-01-01" },
        ],
      },
      version: 1,
    };
    await normalizedEntryStateStorage.setItem(name, JSON.stringify(envelope));
    const restored = JSON.parse((await normalizedEntryStateStorage.getItem(name)) ?? "null");
    expect(restored.state.entries.map((entry: { id: string }) => entry.id)).toEqual(["entry-z", "entry-a"]);
    expect(restored.state.revisions.map((revision: { id: string }) => revision.id)).toEqual(["revision-z", "revision-a"]);
  });
});
