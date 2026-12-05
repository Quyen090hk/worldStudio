import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseRuicConfig } from "../ruicCardImport";
import { importRuicCard } from "./importRuicCard";

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(), save: vi.fn(), remove: vi.fn(), load: vi.fn(), add: vi.fn(),
  assets: [] as { id: string; fingerprint: string }[], world: "world-1",
}));
vi.mock("../ruicCardImport", async (original) => ({ ...await original<typeof import("../ruicCardImport")>(), prepareRuicImport: mocks.prepare }));
vi.mock("../../assets/assetStorage", () => ({ saveAssetFile: mocks.save, removeAssetFile: mocks.remove, loadAssetFile: mocks.load }));
vi.mock("../../assets/stores/useAssetStore", () => ({ useAssetStore: { getState: () => ({ assets: mocks.assets, addAsset: mocks.add }) } }));
vi.mock("../../world/stores/useWorldRegistryStore", () => ({ useWorldRegistryStore: { getState: () => ({ activeWorldId: mocks.world }) } }));

beforeEach(() => {
  vi.clearAllMocks(); mocks.assets = []; mocks.world = "world-1";
  mocks.save.mockResolvedValue(undefined); mocks.remove.mockResolvedValue(undefined); mocks.load.mockResolvedValue(null);
  const card = parseRuicConfig(JSON.stringify({ title: "Card", assets: { subject: "s.png", background: "b.png", text: "t.png" } })).card;
  mocks.prepare.mockResolvedValue({ card, layers: { subject: new File(["subject"], "s.png"), background: new File(["background"], "b.png"), text: new File(["text"], "t.png") } });
  vi.stubGlobal("createImageBitmap", vi.fn().mockImplementation(async () => ({ width: 280, height: 440, close: vi.fn() })));
});
afterEach(() => vi.unstubAllGlobals());

describe("card import transaction", () => {
  it("publishes assets only after all layer writes succeed", async () => {
    const card = await importRuicCard([], new AbortController().signal);
    expect(mocks.save).toHaveBeenCalledTimes(3);
    expect(mocks.add).toHaveBeenCalledTimes(3);
    expect(mocks.add.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.save.mock.invocationCallOrder[2]);
    expect(new Set(Object.values(card.layers)).size).toBe(3);
  });
  it("rolls back all new files on a partial storage failure", async () => {
    mocks.save.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("quota"));
    await expect(importRuicCard([], new AbortController().signal)).rejects.toThrow("quota");
    expect(mocks.add).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledWith(mocks.save.mock.calls[0][0]);
    expect(mocks.remove).toHaveBeenCalledWith(mocks.save.mock.calls[1][0]);
  });
  it("cancels and rolls back if the active world changes during a write", async () => {
    mocks.save.mockImplementationOnce(async () => { mocks.world = "world-2"; });
    await expect(importRuicCard([], new AbortController().signal)).rejects.toThrow("Import cancelled");
    expect(mocks.add).not.toHaveBeenCalled(); expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
  it("reuses identical layers on repeat imports without storing duplicate assets", async () => {
    mocks.assets = [{ id: "existing", fingerprint: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("subject"))), (byte) => byte.toString(16).padStart(2, "0")).join("") }];
    mocks.load.mockResolvedValue(new Blob(["subject"]));
    const card = await importRuicCard([], new AbortController().signal);
    expect(card.layers.subject).toBe("existing"); expect(mocks.save).toHaveBeenCalledTimes(2);
  });
  it("rejects corrupt or misaligned images before storing anything", async () => {
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error("corrupt"));
    await expect(importRuicCard([], new AbortController().signal)).rejects.toThrow("invalidImage");
    expect(mocks.save).not.toHaveBeenCalled();
    vi.mocked(createImageBitmap).mockResolvedValueOnce({ width: 1, height: 1, close: vi.fn() } as unknown as ImageBitmap);
    await expect(importRuicCard([], new AbortController().signal)).rejects.toThrow("misalignedImages");
  });
});
