import { AppRoutes } from "./routes";
import { ClickFeedback } from "../shared/components/ClickFeedback";
import { LazyMotion, MotionConfig } from "motion/react";

/** 延迟加载动效特性集，避免将完整 motion 运行时打入首屏主包。 */
const loadMotionFeatures = () => import("../shared/motion/motionFeatures").then((module) => module.default);

/** 应用根组件，配置全局减敏动效策略并渲染路由与全局点击反馈层。 */
export default function App() {
  return (
    <LazyMotion features={loadMotionFeatures}>
      <MotionConfig reducedMotion="user">
        <AppRoutes />
        <ClickFeedback />
      </MotionConfig>
    </LazyMotion>
  );
}
