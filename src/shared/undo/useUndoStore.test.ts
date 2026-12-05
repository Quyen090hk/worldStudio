import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorldRegistryStore } from "../../features/world/stores/useWorldRegistryStore";
import { withWorldWorkspaceTransition } from "../../features/world/workspaceActivity";
import { useUndoStore } from "./useUndoStore";

afterEach(() => { useUndoStore.getState().dismiss(); useWorldRegistryStore.setState({ activeWorldId: "" }); });

describe("undo workspace ownership", () => {
  it("dismisses a captured deletion when another world becomes active", () => {
    useWorldRegistryStore.setState({ activeWorldId: "origin" });
    const restore = vi.fn(); useUndoStore.getState().show("Origin entry", restore);
    useWorldRegistryStore.setState({ activeWorldId: "destination" });
    expect(useUndoStore.getState().offer).toBeNull();
    useUndoStore.getState().undo(); expect(restore).not.toHaveBeenCalled();
    useWorldRegistryStore.setState({ activeWorldId: "origin" });
    useUndoStore.getState().undo(); expect(restore).not.toHaveBeenCalled();
  });

  it("rejects a stale offer even if it was reinserted after the world switch", () => {
    useWorldRegistryStore.setState({ activeWorldId: "origin" });
    const restore = vi.fn(); useUndoStore.getState().show("Origin entry", restore);
    const stale = useUndoStore.getState().offer;
    useWorldRegistryStore.setState({ activeWorldId: "destination" });
    useUndoStore.setState({ offer: stale });
    useUndoStore.getState().undo(); expect(restore).not.toHaveBeenCalled();
    expect(useUndoStore.getState().offer).toBeNull();
  });

  it("blocks undo while stores are changing before the active world ID commits", async () => {
    useWorldRegistryStore.setState({ activeWorldId: "origin" });
    const restore = vi.fn(); useUndoStore.getState().show("Origin entry", restore);
    await withWorldWorkspaceTransition(async () => {
      expect(useWorldRegistryStore.getState().activeWorldId).toBe("origin");
      useUndoStore.getState().undo();
      expect(restore).not.toHaveBeenCalled();
      useUndoStore.getState().show("Transition entry", restore);
      expect(useUndoStore.getState().offer).toBeNull();
    });
  });

  it("still restores a deletion once in its original workspace", () => {
    useWorldRegistryStore.setState({ activeWorldId: "origin" });
    const restore = vi.fn(); useUndoStore.getState().show("Origin entry", restore);
    useUndoStore.getState().undo(); useUndoStore.getState().undo();
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
