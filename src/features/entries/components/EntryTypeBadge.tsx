import type { MouseEvent } from "react";

import type { EntryType } from "../types";
import { getEntryTypeMeta } from "../utils/entryTypeMeta";
import { useI18n } from "../../../shared/i18n";

type EntryTypeBadgeProps = {
  type: EntryType;
  onClick?: () => void;
};

/** 条目类型徽章组件，支持只读展示或作为可点击的筛选按钮 */
export function EntryTypeBadge({ type, onClick }: EntryTypeBadgeProps) {
  const meta = getEntryTypeMeta(type);
  const { t } = useI18n();

  const className = [
    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[0.68rem] font-bold uppercase tracking-[0.18em] transition",
    meta.badgeClassName,
    onClick
      ? "cursor-pointer hover:border-[var(--border-strong)] hover:brightness-105"
      : "",
  ].join(" ");

  /** 阻止事件冒泡并触发类型徽章点击回调 */
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    onClick?.();
  }

  const content = (
    <>
      <span
        className={["h-1.5 w-1.5 rounded-full", meta.dotClassName].join(" ")}
      />
      {t(`type.${type}`)}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={handleClick} className={className}>
        {content}
      </button>
    );
  }

  return <span className={className}>{content}</span>;
}
