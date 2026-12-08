import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { importContentEntries } from "./contentImportActions";
import { withWorldWorkspaceTransition } from "../world/workspaceActivity";

const mocks = vi.hoisted(() => ({ world: "origin", persist: vi.fn() }));
vi.mock("../entries/stores/normalizedEntryStateStorage", () => ({
  normalizedEntryStateStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  entryPersistStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  waitForEntryStateWrites: mocks.persist,
}));
vi.mock("../world/stores/useWorldRegistryStore", () => ({ useWorldRegistryStore: { getState: () => ({ activeWorldId: mocks.world }) } }));

const input = { title: "New lore", type: "Location" as const, content: "A coast", summary: "", tags: [] };
beforeEach(() => {
  mocks.world = "origin";
  mocks.persist.mockReset().mockResolvedValue(undefined);
  useEntryStore.setState({ entries: [], revisions: [] });
});

describe("content import persistence", () => {
  it("reports completion only after entries and initial revisions are saved", async () => {
    let finish!: () => void;
    mocks.persist.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const done = vi.fn();
    const pending = importContentEntries([input], "origin").then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(useEntryStore.getState().revisions).toHaveLength(1);
    finish();
    await pending;
    expect(done).toHaveBeenCalledWith(1);
  });

  it("rejects a preview from another world or an in-progress switch", async () => {
    mocks.world = "destination";
    await expect(importContentEntries([input], "origin")).rejects.toMatchObject({ name: "AbortError" });
    mocks.world = "origin";
    await withWorldWorkspaceTransition(async () => {
      await expect(importContentEntries([input], "origin")).rejects.toMatchObject({ name: "AbortError" });
    });
    expect(useEntryStore.getState().entries).toHaveLength(0);
  });

  it("removes only this import and its initial revisions after a failed write", async () => {
    const oldId = useEntryStore.getState().createEntry({ ...input, title: "Existing" });
    mocks.persist.mockRejectedValueOnce(new Error("quota"));
    await expect(importContentEntries([input], "origin")).rejects.toThrow("quota");
    expect(useEntryStore.getState().entries.map((entry) => entry.id)).toEqual([oldId]);
    expect(useEntryStore.getState().revisions).toHaveLength(0);
  });

  it("keeps edits and unrelated entries made while persistence is pending", async () => {
    mocks.persist.mockImplementationOnce(async () => {
      const entryId = useEntryStore.getState().entries[0].id;
      useEntryStore.getState().updateEntry(entryId, { ...input, title: "Edited while saving" });
      useEntryStore.getState().createEntry({ ...input, title: "Another entry" });
      throw new Error("quota");
    });
    await expect(importContentEntries([input], "origin")).rejects.toThrow("quota");
    expect(useEntryStore.getState().entries.map((entry) => entry.title)).toEqual(["Another entry", "Edited while saving"]);
    expect(useEntryStore.getState().revisions).toHaveLength(1);
  });

  it("does not roll back another world's records if a save fails after switching", async () => {
    mocks.persist.mockImplementationOnce(async () => {
      mocks.world = "destination";
      useEntryStore.setState({ entries: [], revisions: [] });
      useEntryStore.getState().createEntry({ ...input, title: "Destination entry" });
      throw new Error("quota");
    });
    await expect(importContentEntries([input], "origin")).rejects.toThrow("quota");
    expect(useEntryStore.getState().entries[0].title).toBe("Destination entry");
    expect(mocks.persist).toHaveBeenCalledTimes(1);
  });

  it("finishes failed-import recovery before a queued world switch captures its snapshot", async () => {
    let fail!: (error: Error) => void;
    mocks.persist.mockReturnValueOnce(new Promise<void>((_resolve, reject) => { fail = reject; }));
    const pending = importContentEntries([input], "origin");
    const rejected = expect(pending).rejects.toThrow("quota");
    await Promise.resolve();
    const capture = vi.fn(() => useEntryStore.getState().entries.map((entry) => entry.title));
    const switching = withWorldWorkspaceTransition(async () => { capture(); mocks.world = "destination"; });
    expect(capture).not.toHaveBeenCalled();
    fail(new Error("quota"));
    await rejected;
    await switching;
    expect(capture).toHaveReturnedWith([]);
  });
});
