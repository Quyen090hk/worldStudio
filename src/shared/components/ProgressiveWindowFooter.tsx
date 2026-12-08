import type { RefObject } from "react";
import { useI18n } from "../i18n";

type ProgressiveWindowFooterProps = {
  hasMore: boolean;
  remainingCount: number;
  onShowMore: () => void;
  onShowAll: () => void;
  sentinelRef: RefObject<HTMLDivElement | null>;
};

/** 在分段渲染列表底部渲染滚动观察哨兵与“加载更多 / 显示全部”操作栏。 */
export function ProgressiveWindowFooter({
  hasMore,
  remainingCount,
  onShowMore,
  onShowAll,
  sentinelRef,
}: ProgressiveWindowFooterProps) {
  const { t } = useI18n();
  if (!hasMore) return null;

  return (
    <div
      ref={sentinelRef}
      style={{ overflowAnchor: "none" }}
      className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] px-4 py-3"
    >
      <button
        type="button"
        onClick={onShowMore}
        className="ws-button-secondary rounded-full px-4 py-2 text-xs font-semibold"
      >
        {t("common.showMoreRemaining", { count: remainingCount })}
      </button>
      <button
        type="button"
        onClick={onShowAll}
        className="rounded-full px-3 py-2 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
      >
        {t("common.showAll")}
      </button>
    </div>
  );
}
