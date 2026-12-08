import { create } from "zustand";
import { safeGetLocalStorage, safeSetLocalStorage } from "../storage/safeStorage";

const TOUR_DISMISSED_KEY = "world-studio-tour-dismissed";

export type OnboardingStepId =
  | "concept"
  | "manuscript"
  | "multiWorld"
  | "bindChapter"
  | "entries"
  | "spatial"
  | "backup";

export type OnboardingStepMeta = {
  id: OnboardingStepId;
  route: string;
  titleKey: string;
  descriptionKey: string;
  actionKey: string;
};

export const ONBOARDING_STEPS: readonly OnboardingStepMeta[] = [
  {
    id: "concept",
    route: "/manuscript",
    titleKey: "tour.step.concept.title",
    descriptionKey: "tour.step.concept.desc",
    actionKey: "tour.step.concept.action",
  },
  {
    id: "manuscript",
    route: "/manuscript",
    titleKey: "tour.step.manuscript.title",
    descriptionKey: "tour.step.manuscript.desc",
    actionKey: "tour.step.manuscript.action",
  },
  {
    id: "multiWorld",
    route: "/manuscript",
    titleKey: "tour.step.multiWorld.title",
    descriptionKey: "tour.step.multiWorld.desc",
    actionKey: "tour.step.multiWorld.action",
  },
  {
    id: "bindChapter",
    route: "/manuscript",
    titleKey: "tour.step.bindChapter.title",
    descriptionKey: "tour.step.bindChapter.desc",
    actionKey: "tour.step.bindChapter.action",
  },
  {
    id: "entries",
    route: "/entries",
    titleKey: "tour.step.entries.title",
    descriptionKey: "tour.step.entries.desc",
    actionKey: "tour.step.entries.action",
  },
  {
    id: "spatial",
    route: "/map",
    titleKey: "tour.step.spatial.title",
    descriptionKey: "tour.step.spatial.desc",
    actionKey: "tour.step.spatial.action",
  },
  {
    id: "backup",
    route: "/settings",
    titleKey: "tour.step.backup.title",
    descriptionKey: "tour.step.backup.desc",
    actionKey: "tour.step.backup.action",
  },
];

type OnboardingTourStore = {
  open: boolean;
  stepIndex: number;
  dismissed: boolean;
  openTour: (stepIndex?: number) => void;
  setStepIndex: (index: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  dismissTour: () => void;
  maybeAutoOpenOnFirstEntry: () => void;
};

/** 判断初次进入工作区时是否应自动弹起新手互动引导（兼容测试跳过标记）。 */
function readDismissedFlag() {
  return safeGetLocalStorage(TOUR_DISMISSED_KEY) === "true";
}

export const useOnboardingTourStore = create<OnboardingTourStore>((set, get) => ({
  open: false,
  stepIndex: 0,
  dismissed: readDismissedFlag(),
  /** 打开新手引导浮窗并可选跳转到指定步骤索引。 */
  openTour: (stepIndex) =>
    set((state) => ({
      open: true,
      stepIndex:
        typeof stepIndex === "number"
          ? Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, stepIndex))
          : state.stepIndex,
    })),
  /** 切换当前展示的新手引导步骤编号。 */
  setStepIndex: (index) =>
    set({ stepIndex: Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, index)) }),
  /** 进入新手引导的下一步。 */
  nextStep: () =>
    set((state) => ({
      stepIndex: Math.min(ONBOARDING_STEPS.length - 1, state.stepIndex + 1),
    })),
  /** 返回新手引导的上一步。 */
  prevStep: () =>
    set((state) => ({
      stepIndex: Math.max(0, state.stepIndex - 1),
    })),
  /** 关闭新手引导并持久化记录，避免重复自动弹出。 */
  dismissTour: () => {
    safeSetLocalStorage(TOUR_DISMISSED_KEY, "true");
    set({ open: false, dismissed: true });
  },
  /** 在真实用户首次创建并进入工作区时自动展开互动引导，非侵入且可随时收起。 */
  maybeAutoOpenOnFirstEntry: () => {
    const state = get();
    if (state.dismissed || state.open) return;
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("world-studio-opening-shown") === "true") {
        return;
      }
    } catch {
      // 忽略受限存储环境下的 sessionStorage 读取异常。
    }
    set({ open: true, stepIndex: 0 });
  },
}));
