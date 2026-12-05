export const CARD_LAYERS = ["background", "subject", "effects", "lineart", "text"] as const;
export type CardLayer = typeof CARD_LAYERS[number];
export const CARD_FINISHES = ["pearl", "silver", "gold", "original"] as const;
export type CardFinish = typeof CARD_FINISHES[number];

export type HolographicCard = {
  format: "ruic-v1";
  title: string;
  subtitle: string;
  description: string;
  edition: string;
  collection: string;
  layers: Partial<Record<CardLayer, string>> & { subject: string; background: string; text: string };
  parameters: { subjectScale: number; subjectDepth: number; backgroundDepth: number; effectsScale: number; effectsDepth: number; foil: number };
  safeArea: { scale: number; offset: [number, number] };
  finish: CardFinish;
};

/** 判断未知值是否为非数组的普通对象记录。 */
function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 校验未知值是否符合 `ruic-v1` 全息卡片数据结构与参数范围约束。 */
export function isHolographicCard(value: unknown): value is HolographicCard {
  if (!record(value) || value.format !== "ruic-v1" || !record(value.layers) || !record(value.parameters) || !record(value.safeArea)) return false;
  const p = value.parameters;
  const layers = value.layers;
  /** 判断数值是否为有限数字且落在指定闭区间内。 */
  const inRange = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
  return ["title", "subtitle", "description", "edition", "collection"].every((key) => typeof value[key] === "string" && (value[key] as string).length <= 4000)
    && ["subject", "background", "text"].every((key) => typeof layers[key] === "string" && Boolean(layers[key]))
    && CARD_LAYERS.every((key) => layers[key] === undefined || typeof layers[key] === "string")
    && inRange(p.subjectScale, 0.5, 2) && inRange(p.effectsScale, 0.5, 2)
    && inRange(p.subjectDepth, -1, 1) && inRange(p.backgroundDepth, -1, 1) && inRange(p.effectsDepth, -1, 1) && inRange(p.foil, 0, 1)
    && inRange(value.safeArea.scale, 0.5, 2) && Array.isArray(value.safeArea.offset) && value.safeArea.offset.length === 2 && value.safeArea.offset.every((v) => inRange(v, -1, 1))
    && CARD_FINISHES.includes(value.finish as CardFinish);
}

/** 使用映射函数重映射全息卡片各图层的资源 ID。 */
export function remapCardAssets(card: HolographicCard | undefined, remap: (id: string) => string) {
  return card ? { ...card, layers: Object.fromEntries(Object.entries(card.layers).map(([key, id]) => [key, remap(id)])) as HolographicCard["layers"] } : undefined;
}

/** 从全息卡片中移除指定资源 ID；若为核心必需图层（subject/background/text）则整卡置空。 */
export function removeCardAsset(card: HolographicCard | undefined, assetId: string) {
  if (!card || !Object.values(card.layers).includes(assetId)) return card;
  if ([card.layers.subject, card.layers.background, card.layers.text].includes(assetId)) return undefined;
  return { ...card, layers: Object.fromEntries(Object.entries(card.layers).filter(([, id]) => id !== assetId)) as HolographicCard["layers"] };
}
