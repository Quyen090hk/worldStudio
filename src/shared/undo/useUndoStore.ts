import { create } from "zustand";
import { useWorldRegistryStore } from "../../features/world/stores/useWorldRegistryStore";
import { isWorldWorkspaceTransitioning } from "../../features/world/workspaceActivity";

type UndoOffer = {
  id: number;
  label: string;
  expiresAt: number;
  worldId: string;
  run: () => void;
};

type UndoStore = {
  offer: UndoOffer | null;
  show: (label: string, run: () => void) => void;
  dismiss: (id?: number) => void;
  undo: () => void;
};

export const UNDO_DURATION_MS = 8_000;

export const useUndoStore = create<UndoStore>((set, get) => ({
  offer: null,
  show: (label, run) =>
    set({ offer: isWorldWorkspaceTransitioning() ? null : { id: Date.now(), label, expiresAt: Date.now() + UNDO_DURATION_MS, worldId: useWorldRegistryStore.getState().activeWorldId, run } }),
  dismiss: (id) => set((state) => (!id || state.offer?.id === id ? { offer: null } : state)),
  undo: () => {
    const offer = get().offer;
    if (!offer || offer.expiresAt < Date.now() || isWorldWorkspaceTransitioning() || offer.worldId !== useWorldRegistryStore.getState().activeWorldId) return set({ offer: null });
    set({ offer: null });
    offer.run();
  },
}));

// A callback captures objects from one workspace. It must never survive a switch.
const unsubscribeWorld = useWorldRegistryStore.subscribe((state, previous) => {
  if (state.activeWorldId !== previous.activeWorldId) useUndoStore.getState().dismiss();
});
if (import.meta.hot) import.meta.hot.dispose(unsubscribeWorld);
