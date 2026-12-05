import { AssetThumbnail } from "../../assets/components/AssetThumbnail";
import type { Entry } from "../types";
import { HolographicCardView } from "./HolographicCardView";

/** 在条目卡片中展示主视觉图或全息卡主体缩略图 */
export function EntryCardVisual({ entry }: { entry: Entry }) {
  const assetId = entry.media?.primaryAssetId ?? entry.media?.holographicCard?.layers.subject;
  if (!assetId) return null;
  const aspect = entry.type === "Character" ? "aspect-[3/4]" : entry.type === "Organization" ? "aspect-square" : "aspect-[4/3]";
  return <AssetThumbnail assetId={assetId} alt={entry.title} className={`w-16 rounded-xl ${aspect}`} />;
}

/** 在条目详情页顶部展示横幅图、主头像及交互式全息卡 */
export function EntryHeroMedia({ entry }: { entry: Entry }) {
  const bannerId = entry.media?.bannerAssetId;
  const primaryId = entry.media?.primaryAssetId;
  const card = entry.media?.holographicCard;
  if (!bannerId && !primaryId && !card) return null;
  return <div className="mb-7 space-y-3">
    {bannerId || primaryId ? <div className="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border)]">
    {bannerId ? <AssetThumbnail assetId={bannerId} alt="" className="aspect-[21/7] w-full" /> : null}
    {primaryId ? <div className={`${bannerId ? "-mt-14 ml-6 mb-5" : "p-5"} relative w-fit`}><AssetThumbnail assetId={primaryId} alt={entry.title} className={`${entry.type === "Character" ? "h-32 w-24" : "h-24 w-24"} rounded-[var(--radius-control)] border-4 border-[var(--surface-solid)] shadow-[var(--shadow-soft)]`} /></div> : null}
    </div> : null}
    {card ? <HolographicCardView key={JSON.stringify(card)} card={card} /> : null}
  </div>;
}

/** 展示条目关联的画廊图片网格 */
export function EntryGallery({ entry }: { entry: Entry }) {
  const ids = entry.media?.galleryAssetIds?.filter(Boolean) ?? [];
  if (!ids.length) return null;
  return <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3">{ids.map((id) => <AssetThumbnail key={id} assetId={id} alt="" className="aspect-[4/3] w-full rounded-xl border border-[var(--border)]" />)}</section>;
}
