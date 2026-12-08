import { CheckCircle2, ChevronLeft, ChevronRight, Compass, X } from "lucide-react";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { useEntryStore } from "../../features/entries/stores/useEntryStore";
import { useManuscriptStore } from "../../features/manuscript/stores/useManuscriptStore";
import { getActiveManuscript, getManuscriptWorldIds } from "../../features/manuscript/manuscriptWorlds";
import { useWorldRegistryStore } from "../../features/world/stores/useWorldRegistryStore";
import { useI18n } from "../i18n";
import { ONBOARDING_STEPS, useOnboardingTourStore, type OnboardingStepId } from "../onboarding/onboardingTour";

/** 右下角非阻塞式新手互动引导卡，实时感知用户创建书稿、多世界、绑定章节与词条进度并支持一步跳转。 */
export function WorkspaceOnboardingTour() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const open = useOnboardingTourStore((state) => state.open);
  const stepIndex = useOnboardingTourStore((state) => state.stepIndex);
  const nextStep = useOnboardingTourStore((state) => state.nextStep);
  const prevStep = useOnboardingTourStore((state) => state.prevStep);
  const dismissTour = useOnboardingTourStore((state) => state.dismissTour);
  const maybeAutoOpen = useOnboardingTourStore((state) => state.maybeAutoOpenOnFirstEntry);

  const activeWorldId = useWorldRegistryStore((state) => state.activeWorldId);
  const worlds = useWorldRegistryStore((state) => state.worlds);
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const nodes = useManuscriptStore((state) => state.nodes);
  const activeManuscriptId = useManuscriptStore((state) => state.activeManuscriptId);
  const activeManuscriptByWorld = useManuscriptStore((state) => state.activeManuscriptByWorld);
  const entries = useEntryStore((state) => state.entries);

  useEffect(() => {
    maybeAutoOpen();
  }, [maybeAutoOpen]);

  useEffect(() => {
    if (!open) return;
    /** 按下 Escape 键时收起并关闭新手引导浮窗。 */
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") dismissTour();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dismissTour, open]);

  if (!open) return null;

  const activeManuscript = getActiveManuscript(manuscripts, activeManuscriptId, activeManuscriptByWorld, activeWorldId);
  const linkedWorldsCount = activeManuscript ? getManuscriptWorldIds(activeManuscript).length : worlds.filter((w) => !w.archived).length;
  const hasBoundChapter = nodes.some((node) => typeof node.worldId === "string" && Boolean(node.worldId.trim()));
  const completedByStep: Record<OnboardingStepId, boolean> = {
    concept: true,
    manuscript: manuscripts.length > 0,
    multiWorld: linkedWorldsCount >= 2 || worlds.filter((w) => !w.archived).length >= 2,
    bindChapter: hasBoundChapter,
    entries: entries.length > 0,
    spatial: false,
    backup: false,
  };

  const step = ONBOARDING_STEPS[stepIndex] ?? ONBOARDING_STEPS[0];
  const isCompleted = completedByStep[step.id];
  const isLast = stepIndex === ONBOARDING_STEPS.length - 1;

  return (
    <aside
      role="dialog"
      aria-label={t("tour.title")}
      style={{ width: "min(22rem, calc(100vw - 2rem))", bottom: "1rem", right: "1rem" }}
      className="ws-dropdown-surface fixed z-50 p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <Compass size={15} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-[var(--text-faint)]">
              {t("tour.title")} · {stepIndex + 1} / {ONBOARDING_STEPS.length}
            </p>
            <h2 className="ws-display text-lg font-semibold leading-snug text-[var(--text)]">
              {t(step.titleKey)}
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissTour}
          aria-label={t("common.close")}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
        >
          <X size={14} />
        </button>
      </div>

      <p className="mt-2.5 text-xs leading-5 text-[var(--text-muted)]">
        {t(step.descriptionKey)}
      </p>

      {isCompleted && step.id !== "concept" ? (
        <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 size={13} />
          <span>{t("tour.stepDone")}</span>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => navigate(step.route)}
          className="ws-button-secondary rounded-full px-3 py-1.5 text-xs font-semibold"
        >
          {t(step.actionKey)}
        </button>
        {step.id === "spatial" ? (
          <>
            <button type="button" onClick={() => navigate("/graph")} className="rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]">
              {t("nav.graph")}
            </button>
            <button type="button" onClick={() => navigate("/timeline")} className="rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]">
              {t("nav.timeline")}
            </button>
            <button type="button" onClick={() => navigate("/canvas")} className="rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]">
              {t("nav.canvas")}
            </button>
          </>
        ) : null}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3">
        <button
          type="button"
          disabled={stepIndex === 0}
          onClick={prevStep}
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-muted)] disabled:opacity-35"
        >
          <ChevronLeft size={13} />
          {t("common.previous")}
        </button>
        <div className="flex items-center gap-1.5">
          {!isLast ? (
            <button
              type="button"
              onClick={nextStep}
              className="ws-button-primary flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold"
            >
              {t("common.next")}
              <ChevronRight size={13} />
            </button>
          ) : (
            <button
              type="button"
              onClick={dismissTour}
              className="ws-button-primary rounded-full px-3.5 py-1.5 text-xs font-semibold"
            >
              {t("tour.finish")}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
