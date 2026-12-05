import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { indexedDbStateStorage } from "../../../shared/storage/database";

const REGISTRY_STORAGE_NAME = "world-studio.world-registry.v1";
const REGISTRY_VERSION = 3;

export type WorldRecord = { id: string; name: string; description: string; createdAt: string; updatedAt: string; archived?: boolean };

/** 在展示新的活跃世界前持久化完整的目标世界注册表。 */
export function stageWorldRegistry(worlds: WorldRecord[], activeWorldId: string) {
  return indexedDbStateStorage.setItem(REGISTRY_STORAGE_NAME, JSON.stringify({
    state: { worlds, activeWorldId },
    version: REGISTRY_VERSION,
  }));
}
type WorldRegistryStore = {
  activeWorldId: string;
  worlds: WorldRecord[];
  setActive: (id: string) => void;
  upsert: (world: WorldRecord) => void;
  remove: (id: string) => void;
  replace: (worlds: WorldRecord[], activeWorldId: string) => void;
};

export const useWorldRegistryStore = create<WorldRegistryStore>()(
  persist(
    (set) => ({
      activeWorldId: "",
      worlds: [],
      setActive: (activeWorldId) => set({ activeWorldId }),
      upsert: (world) => set((state) => ({ worlds: state.worlds.some((item) => item.id === world.id) ? state.worlds.map((item) => item.id === world.id ? world : item) : [...state.worlds, world] })),
      remove: (id) => set((state) => ({ worlds: state.worlds.filter((item) => item.id !== id) })),
      replace: (worlds, activeWorldId) => set({ worlds, activeWorldId }),
    }),
    {
      name: REGISTRY_STORAGE_NAME,
      storage: createJSONStorage(() => indexedDbStateStorage),
      version: REGISTRY_VERSION,
      migrate: (persisted) => {
        const state = persisted && typeof persisted === "object"
          ? persisted as Partial<WorldRegistryStore>
          : {};
        const worlds = Array.isArray(state.worlds)
          ? state.worlds.filter((world): world is WorldRecord =>
            Boolean(world && typeof world.id === "string" && typeof world.name === "string"))
          : [];
        const requestedActiveId = typeof state.activeWorldId === "string" ? state.activeWorldId : "";
        return {
          worlds,
          activeWorldId: worlds.some((world) => world.id === requestedActiveId)
            ? requestedActiveId
            : worlds[0]?.id ?? "",
        };
      },
    },
  ),
);
