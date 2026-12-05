import { loadAssetFile, removeAssetFile, saveAssetFile } from "../../assets/assetStorage";
import { useAssetStore } from "../../assets/stores/useAssetStore";
import type { AssetRecord } from "../../assets/types";
import { useWorldRegistryStore } from "../../world/stores/useWorldRegistryStore";
import type { HolographicCard } from "../holographicCard";
import { CardImportError, prepareRuicImport } from "../ruicCardImport";

/** 解析、解码校验并导入 RuiC 全息卡片图层资源，失败时自动回滚已写入文件。 */
export async function importRuicCard(files: File[], signal: AbortSignal) {
  const worldId = useWorldRegistryStore.getState().activeWorldId;
  /** 检查导入任务是否已被取消或当前活动世界已切换。 */
  const checkActive = () => {
    if (signal.aborted || worldId !== useWorldRegistryStore.getState().activeWorldId) throw new DOMException("Import cancelled", "AbortError");
  };
  const prepared = await prepareRuicImport(files);
  checkActive();
  // Decode before writing: corrupt PNGs must never replace an existing working card.
  let dimensions = "";
  for (const file of Object.values(prepared.layers)) {
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new CardImportError("invalidImage", file.name); }
    const current = `${bitmap.width}x${bitmap.height}`;
    const tooLarge = bitmap.width > 8192 || bitmap.height > 8192 || bitmap.width * bitmap.height > 32_000_000;
    bitmap.close();
    if (tooLarge) throw new CardImportError("tooLarge", file.name);
    if (dimensions && dimensions !== current) throw new CardImportError("misalignedImages");
    dimensions = current;
    checkActive();
  }
  const staged: AssetRecord[] = [];
  const layers: Record<string, string> = {};
  try {
    for (const [layer, file] of Object.entries(prepared.layers)) {
      checkActive();
      const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const existing = [...useAssetStore.getState().assets, ...staged].find((asset) => asset.fingerprint === fingerprint);
      if (existing && await loadAssetFile(existing.id)) { layers[layer] = existing.id; continue; }
      const now = new Date().toISOString();
      const asset: AssetRecord = { id: `asset-${crypto.randomUUID()}`, name: file.name, kind: "image", mediaType: "image/png", size: file.size, fingerprint, tags: ["RuiC"], createdAt: now, updatedAt: now };
      staged.push(asset);
      await saveAssetFile(asset.id, file);
      layers[layer] = asset.id;
    }
    checkActive();
    staged.forEach((asset) => useAssetStore.getState().addAsset(asset));
    return { ...prepared.card, layers: layers as HolographicCard["layers"] };
  } catch (error) {
    await Promise.allSettled(staged.map((asset) => removeAssetFile(asset.id)));
    throw error;
  }
}
