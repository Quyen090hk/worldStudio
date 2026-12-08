import { describe, expect, it, vi } from "vitest";

import type * as Database from "./database";

const batches = vi.hoisted(() => [] as Array<Array<{ type: string; store: string; key: IDBValidKey }>>);

vi.mock("./database", async (importOriginal) => {
  const actual = await importOriginal<typeof Database>();
  return {
    ...actual,
    writeBatch: vi.fn(async (operations: Parameters<typeof actual.writeBatch>[0]) => {
      batches.push(operations.map(({ type, store, key }) => ({ type, store, key })));
      return actual.writeBatch(operations);
    }),
  };
});

const { createNormalizedPersistStorage } = await import("./normalizedPersistStorage");
const { readRecord, STORE_ENTRIES, STORE_STATE } = await import("./database");

type Item = { id: string; title: string };
type State = { items: Item[]; label: string };

/** 创建测试用的拆分存储实例。 */
function createStorage() {
  return createNormalizedPersistStorage<State>({
    collections: [{ field: "items", idsField: "_itemIds", store: STORE_ENTRIES }],
    delayMs: 10_000,
  });
}

describe("normalized persist storage", () => {
  it("coalesces rapid updates into one atomic batch with only changed records", async () => {
    const { storage, waitForWrites } = createStorage();
    const a = { id: "coalesce-a", title: "A" };
    const b = { id: "coalesce-b", title: "B" };
    storage.setItem("coalesce", { state: { items: [a, b], label: "one" }, version: 1 });
    await waitForWrites();
    batches.length = 0;

    const editedA = { ...a, title: "A2" };
    storage.setItem("coalesce", { state: { items: [{ ...a, title: "A1" }, b], label: "two" }, version: 1 });
    storage.setItem("coalesce", { state: { items: [editedA, b], label: "three" }, version: 1 });
    await waitForWrites();

    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual([
      { type: "put", store: STORE_ENTRIES, key: "coalesce-a" },
      { type: "put", store: STORE_STATE, key: "coalesce" },
    ]);
    const restored = await storage.getItem("coalesce");
    expect(restored?.state).toMatchObject({ items: [editedA, b], label: "three" });
  });

  it("deletes removed records in the same transaction as the index", async () => {
    const { storage, waitForWrites } = createStorage();
    const a = { id: "remove-a", title: "A" };
    const b = { id: "remove-b", title: "B" };
    storage.setItem("remove", { state: { items: [a, b], label: "" }, version: 1 });
    await waitForWrites();
    batches.length = 0;
    storage.setItem("remove", { state: { items: [b], label: "" }, version: 1 });
    await waitForWrites();
    expect(batches[0]).toEqual([
      { type: "delete", store: STORE_ENTRIES, key: "remove-a" },
      { type: "put", store: STORE_STATE, key: "remove" },
    ]);
    expect((await storage.getItem("remove"))?.state.items).toEqual([b]);
  });

  it("does not rewrite records whose references survive hydration", async () => {
    const { storage, waitForWrites } = createStorage();
    storage.setItem("hydrate", { state: { items: [{ id: "hydrate-a", title: "A" }], label: "" }, version: 1 });
    await waitForWrites();
    const restored = await storage.getItem("hydrate");
    batches.length = 0;
    storage.setItem("hydrate", { state: { ...restored!.state, label: "renamed" }, version: 1 });
    await waitForWrites();
    expect(batches[0]).toEqual([{ type: "put", store: STORE_STATE, key: "hydrate" }]);
  });

  it("stores keyed dictionaries as separate records and restores them", async () => {
    const { storage, waitForWrites } = createNormalizedPersistStorage<{ geometry: Record<string, { rings: number[] }>; markers: number[] }>({
      collections: [{ field: "geometry", idsField: "_geometryIds", store: STORE_ENTRIES, kind: "record" }],
    });
    const geometry = { "map-a": { rings: [1, 2] }, "map-b": { rings: [3] } };
    storage.setItem("keyed", { state: { geometry, markers: [1] }, version: 3 });
    await waitForWrites();
    const envelope = JSON.parse((await readRecord<string>(STORE_STATE, "keyed"))!);
    expect(envelope.state).toMatchObject({ geometry: {}, _geometryIds: ["map-a", "map-b"], markers: [1] });

    const restored = await storage.getItem("keyed");
    expect(restored).toMatchObject({ version: 3, state: { geometry, markers: [1] } });
    batches.length = 0;
    storage.setItem("keyed", { state: { ...restored!.state, markers: [1, 2] }, version: 3 });
    await waitForWrites();
    expect(batches[0]).toEqual([{ type: "put", store: STORE_STATE, key: "keyed" }]);
  });
});
