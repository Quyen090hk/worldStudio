import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type ProgressiveWindowOptions = {
  initialCount?: number;
  step?: number;
  resetKey: string;
  ensureIndex?: number;
};

/** 计算当前可视窗口切片的起止长度。 */
export function computeVisibleWindowCount(
  totalCount: number,
  requestedCount: number,
  ensureIndex?: number,
) {
  const minForEnsure =
    typeof ensureIndex === "number" && ensureIndex >= 0 ? ensureIndex + 1 : 0;
  return Math.min(totalCount, Math.max(requestedCount, minForEnsure));
}

/** 根据集合总长度与步进值生成渐进式分页窗口，降低超大数据集下的首屏与滚动 DOM 规模。 */
export function useProgressiveWindow<T>(
  items: readonly T[],
  { initialCount = 60, step = 60, resetKey, ensureIndex }: ProgressiveWindowOptions,
) {
  const [windowState, setWindowState] = useState<{ resetKey: string; count: number }>(() => ({
    resetKey,
    count: initialCount,
  }));
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const baseCount = windowState.resetKey === resetKey ? windowState.count : initialCount;
  const visibleCount = computeVisibleWindowCount(items.length, baseCount, ensureIndex);
  const remainingCount = Math.max(0, items.length - visibleCount);
  const hasMore = remainingCount > 0;

  /** 增量展开下一批列表项。 */
  const showMore = useCallback(() => {
    setWindowState((current) => {
      const currentCount = current.resetKey === resetKey ? current.count : initialCount;
      const nextCount = computeVisibleWindowCount(items.length, currentCount + step, ensureIndex);
      return { resetKey, count: nextCount };
    });
  }, [ensureIndex, initialCount, items.length, resetKey, step]);

  /** 一次性展开当前过滤结果中的全部项目。 */
  const showAll = useCallback(() => {
    setWindowState({ resetKey, count: items.length });
  }, [items.length, resetKey]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!hasMore || !sentinel || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          showMore();
        }
      },
      { rootMargin: "240px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, showMore, visibleCount]);

  const visibleItems = useMemo(
    () => (visibleCount >= items.length ? items : items.slice(0, visibleCount)),
    [items, visibleCount],
  );

  return {
    visibleItems,
    visibleCount,
    totalCount: items.length,
    remainingCount,
    hasMore,
    showMore,
    showAll,
    sentinelRef,
  };
}
