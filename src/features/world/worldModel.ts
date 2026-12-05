import type { WorldProfile } from "./types";

export const MAX_WORLD_NAME_LENGTH = 80;
export const MAX_WORLD_DESCRIPTION_LENGTH = 280;
export const LEGACY_DEFAULT_WORLD_DESCRIPTION =
  "Local-first lore, maps, timelines, and world references.";

/** 清除旧版默认世界描述占位文案。 */
export function removeLegacyDefaultWorldDescription(description: string) {
  return description === LEGACY_DEFAULT_WORLD_DESCRIPTION ? "" : description;
}

/** 创建包含初始名称与时间戳的默认世界档案。 */
export function createDefaultWorldProfile(): WorldProfile {
  const now = new Date().toISOString();
  return {
    name: "Untitled World",
    description: "",
    createdAt: now,
    updatedAt: now,
  };
}

/** 规范化并截断世界名称与描述输入。 */
export function normalizeWorldProfileInput(name: string, description: string) {
  return {
    name: name.trim().slice(0, MAX_WORLD_NAME_LENGTH),
    description: removeLegacyDefaultWorldDescription(description.trim()).slice(
      0,
      MAX_WORLD_DESCRIPTION_LENGTH,
    ),
  };
}
