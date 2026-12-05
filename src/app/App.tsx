import { AppRoutes } from "./routes";
import { ClickFeedback } from "../shared/components/ClickFeedback";
import { MotionConfig } from "motion/react";

/** 应用根组件，配置全局减敏动效策略并渲染路由与全局点击反馈层。 */
export default function App() {
  return <MotionConfig reducedMotion="user"><AppRoutes /><ClickFeedback /></MotionConfig>;
}
