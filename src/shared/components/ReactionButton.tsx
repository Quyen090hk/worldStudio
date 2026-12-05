import { CheckCircle2, Circle, Heart } from "lucide-react";
import type { ReactNode } from "react";

/** 通用反馈操作按钮，用于收藏（heart）或完成（check）状态的切换与动效提示。 */
export function ReactionButton({ active, onClick, label, kind = "favorite", size = 17, className = "", children }: { active: boolean; onClick: () => void; label: string; kind?: "favorite" | "complete"; size?: number; className?: string; children?: ReactNode }) {
  const Icon = kind === "favorite" ? Heart : active ? CheckCircle2 : Circle;
  return <button type="button" onClick={onClick} aria-label={label} aria-pressed={active} data-click-feedback="reaction" data-feedback-tone={kind}
    className={`ws-reaction-button ${kind === "favorite" ? "ws-favorite-button" : "ws-complete-button"} ${className}`}>
    <span data-feedback-icon className={`ws-reaction-icon ${children ? "ws-reaction-icon-inline" : ""}`}><Icon size={size} fill={kind === "favorite" && active ? "currentColor" : "none"} /></span>
    {children}
  </button>;
}
