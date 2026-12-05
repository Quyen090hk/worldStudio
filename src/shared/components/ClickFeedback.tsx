import { useEffect } from "react";
import { installClickFeedback } from "../motion/clickFeedback";

/** 挂载全局点击微反馈监听器的无渲染组件。 */
export function ClickFeedback() {
  useEffect(installClickFeedback, []);
  return null;
}
