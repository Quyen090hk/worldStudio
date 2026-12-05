export const editorialEase = [0.19, 1, 0.22, 1] as const;

export const swissSpring = {
  type: "spring",
  stiffness: 460,
  damping: 36,
  mass: 0.85,
} as const;

export const sheetSpring = {
  type: "spring",
  stiffness: 380,
  damping: 34,
  mass: 0.9,
} as const;

export const pageTransition = {
  initial: {
    opacity: 0,
    y: 10,
  },
  animate: {
    opacity: 1,
    y: 0,
  },
  transition: {
    duration: 0.28,
    ease: editorialEase,
  },
} as const;

export const listContainer = {
  initial: {},
  animate: {
    transition: {
      staggerChildren: 0.024,
      delayChildren: 0.02,
    },
  },
} as const;

export const listItem = {
  initial: {
    opacity: 0,
    y: 8,
  },
  animate: {
    opacity: 1,
    y: 0,
  },
  transition: {
    duration: 0.24,
    ease: editorialEase,
  },
} as const;

export const sheetPanel = {
  initial: {
    opacity: 0,
    x: 16,
  },
  animate: {
    opacity: 1,
    x: 0,
  },
  exit: {
    opacity: 0,
    x: 14,
  },
  transition: sheetSpring,
} as const;

export const popoverMotion = {
  initial: {
    opacity: 0,
    y: -6,
    scale: 0.985,
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
  },
  exit: {
    opacity: 0,
    y: -4,
    scale: 0.985,
  },
  transition: {
    duration: 0.2,
    ease: editorialEase,
  },
} as const;
