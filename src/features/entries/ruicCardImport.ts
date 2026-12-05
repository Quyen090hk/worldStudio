import { MAX_ASSET_BYTES } from "../assets/assetModel";
import { CARD_FINISHES, CARD_LAYERS, type CardLayer, type HolographicCard } from "./holographicCard";

export class CardImportError extends Error {
  code: string;
  detail: string;
  constructor(code: string, detail = "") { super(code); this.code = code; this.detail = detail; }
}

/** 判断未知值是否为非数组的普通对象记录。 */
function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 规范化并校验卡片资源相对路径，防止路径穿越或非法字符。 */
function localPath(value: string) {
  const path = value.replaceAll("\\", "/").replace(/^(\.\/)+/, "");
  if (!path || /[:?#]/u.test(path) || [...path].some((char) => char.charCodeAt(0) < 32) || path.startsWith("/") || path.split("/").some((part) => !part || part === ".." || part === ".")) throw new CardImportError("invalidPath", value);
  return path;
}

/** 解析并校验 `card-config.json` 配置文本，返回卡片元数据与图层路径映射。 */
export function parseRuicConfig(input: string) {
  let value: unknown;
  try { value = JSON.parse(input.replace(/^\uFEFF/, "")); } catch { throw new CardImportError("invalidConfig"); }
  if (!record(value) || !record(value.assets)) throw new CardImportError("invalidConfig");
  /** 读取并校验长度不超过 4000 的可选文本字段。 */
  const text = (key: string) => {
    const v = value[key];
    if (v === undefined) return "";
    if (typeof v !== "string" || v.length > 4000) throw new CardImportError("invalidConfig", key);
    return v;
  };
  const p = value.parameters;
  if (p !== undefined && !record(p)) throw new CardImportError("invalidConfig", "parameters");
  /** 读取并校验数值字段，使用默认值回退并裁剪到指定区间。 */
  const number = (source: Record<string, unknown>, key: string, fallback: number, min: number, max: number) => {
    const v = source[key];
    if (v === undefined) return fallback;
    if (typeof v !== "number" || !Number.isFinite(v)) throw new CardImportError("invalidConfig", key);
    return Math.max(min, Math.min(max, v));
  };
  const params = record(p) ? p : {};
  const area = value.safeArea;
  if (area !== undefined && !record(area)) throw new CardImportError("invalidConfig", "safeArea");
  const safe = record(area) ? area : {};
  const offset = safe.offset ?? [0, 0];
  if (!Array.isArray(offset) || offset.length !== 2 || offset.some((v) => typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 1)) throw new CardImportError("invalidConfig", "safeArea.offset");
  const paths: Partial<Record<CardLayer, string>> = {};
  for (const layer of CARD_LAYERS) {
    const path = value.assets[layer];
    if (path === undefined && (layer === "effects" || layer === "lineart")) continue;
    if (typeof path !== "string") throw new CardImportError("invalidConfig", layer);
    paths[layer] = localPath(path);
    if (!paths[layer].toLowerCase().endsWith(".png")) throw new CardImportError("invalidImage", path);
  }
  const finish = record(value.appearance) ? value.appearance.finish : undefined;
  const card: Omit<HolographicCard, "layers"> = {
    format: "ruic-v1", title: text("title"), subtitle: text("subtitle"), description: text("description"), edition: text("edition"), collection: text("collection"),
    parameters: {
      subjectScale: number(params, "subjectScale", 1.25, 0.5, 2), subjectDepth: number(params, "subjectDepth", 0.4, -1, 1),
      backgroundDepth: number(params, "backgroundDepth", -0.25, -1, 1), effectsScale: number(params, "effectsScale", 1, 0.5, 2),
      effectsDepth: number(params, "effectsDepth", 0.5, -1, 1), foil: number(params, "foil", 0.65, 0, 1),
    },
    safeArea: { scale: number(safe, "scale", 1, 0.5, 2), offset: offset as [number, number] },
    finish: CARD_FINISHES.includes(finish as HolographicCard["finish"]) ? finish as HolographicCard["finish"] : "pearl",
  };
  return { card, paths };
}

/** 从上传文件列表定位并校验 RuiC 卡片配置与各 PNG 图层文件。 */
export async function prepareRuicImport(files: File[]) {
  /** 提取文件的规范化相对路径或文件名。 */
  const pathOf = (file: File) => file.webkitRelativePath ? localPath(file.webkitRelativePath) : file.name;
  const configs = files.filter((file) => file.name.toLowerCase() === "card-config.json");
  if (!configs.length) throw new CardImportError("missingConfig");
  // A pipeline project has both root and web configs. Prefer the root; refuse unrelated cards.
  configs.sort((a, b) => pathOf(a).split("/").length - pathOf(b).split("/").length);
  const config = configs[0];
  const configPath = pathOf(config);
  const directory = configPath.slice(0, configPath.lastIndexOf("/") + 1);
  if (configs.slice(1).some((file) => !directory || !pathOf(file).startsWith(`${directory}web/`))) throw new CardImportError("multipleConfigs");
  if (config.size > 1024 * 1024) throw new CardImportError("tooLarge", config.name);
  const parsed = parseRuicConfig(await config.text());
  const layers: Partial<Record<CardLayer, File>> = {};
  const folderSelection = Boolean(config.webkitRelativePath);
  for (const layer of CARD_LAYERS) {
    const path = parsed.paths[layer];
    if (!path) continue;
    const matches = files.filter((file) => folderSelection ? pathOf(file) === `${directory}${path}` : file.name === path.split("/").at(-1));
    if (matches.length !== 1) throw new CardImportError("missingImage", path);
    const file = matches[0];
    if (file.size > MAX_ASSET_BYTES) throw new CardImportError("tooLarge", file.name);
    const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (![137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => signature[index] === byte)) throw new CardImportError("invalidImage", file.name);
    layers[layer] = new File([file], file.name, { type: "image/png" });
  }
  return { card: parsed.card, layers };
}
