import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { pageTransition } from "../motion/presets";

type MotionPageProps = {
  children: ReactNode;
  className?: string;
};

/** 页面级过渡动画包装容器，遵循系统的减弱动态效果偏好设置。 */
export function MotionPage({ children, className = "" }: MotionPageProps) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      initial={reduceMotion ? false : pageTransition.initial}
      animate={pageTransition.animate}
      transition={reduceMotion ? { duration: 0 } : pageTransition.transition}
      className={`ws-motion-page ${className}`}
    >
      {children}
    </motion.div>
  );
}
