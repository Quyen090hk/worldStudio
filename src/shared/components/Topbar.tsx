import { m } from "motion/react";
import { Compass, Moon, Plus, Sun } from "lucide-react";
import { Link } from "react-router-dom";

import { useTheme } from "../theme/ThemeContext";
import { useEntryStore } from "../../features/entries/stores/useEntryStore";
import { ManuscriptSwitcher } from "../../features/manuscript/components/ManuscriptSwitcher";
import { WorldSwitcher } from "../../features/world/components/WorldSwitcher";
import { useOnboardingTourStore } from "../onboarding/onboardingTour";
import { useI18n } from "../i18n";
import { GlobalSearch } from "./GlobalSearch";
import { ModuleSwitcher } from "./ModuleSwitcher";
import { LanguageMenu } from "./LanguageMenu";
import { WorkspaceNavigation } from "./WorkspaceNavigation";
import { StudioMark } from "./StudioMark";

/** 顶部全局导航栏，包含品牌标识、书稿与世界切换器、新手引导入口、全局搜索、主题/语言切换及新建条目按钮。 */
export function Topbar() {
  const openCreateEntry = useEntryStore((state) => state.openCreateEntry);
  const openTour = useOnboardingTourStore((state) => state.openTour);
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  const ThemeIcon = theme === "dark" ? Moon : Sun;

  return (
    <header className="ws-topbar sticky top-0 z-[45] border-b border-[var(--border)] px-2 pt-2.5 pb-2.5 sm:px-4 lg:px-8 lg:pb-0">
      <div className="mx-auto flex w-full max-w-[94rem] items-center gap-1.5 sm:gap-3 lg:gap-5">
        <Link to="/manuscript" className="ws-brand-link hidden shrink-0 items-center gap-2.5 md:flex" aria-label="World Studio">
          <span className="ws-brand-mark flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] text-[var(--accent)]"><StudioMark /></span>
          <span className="hidden xl:inline">World Studio</span>
        </Link>
        <ManuscriptSwitcher />
        <span className="hidden text-[var(--border-strong)] md:inline">/</span>
        <WorldSwitcher />
        <span className="hidden text-[var(--border-strong)] md:inline lg:hidden">/</span>
        <div className="lg:hidden"><ModuleSwitcher /></div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:gap-3">
          <div className="min-w-0 flex-1 sm:flex sm:justify-end">
            <GlobalSearch />
          </div>

          <button
            type="button"
            onClick={() => openTour()}
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] sm:flex"
            aria-label={t("tour.open")}
            title={t("tour.open")}
          >
            <Compass size={17} strokeWidth={1.7} />
          </button>

          <m.button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] sm:flex"
            aria-label={
              theme === "dark"
                ? t("theme.switchToLight")
                : t("theme.switchToDark")
            }
            aria-pressed={theme === "dark"}
            title={
              theme === "dark"
                ? t("theme.switchToLight")
                : t("theme.switchToDark")
            }
          >
            <m.span
              initial={false}
              animate={{ rotate: theme === "dark" ? 180 : 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="flex"
            >
              <ThemeIcon size={17} strokeWidth={1.7} />
            </m.span>
          </m.button>

          <div className="hidden sm:block">
            <LanguageMenu compact />
          </div>

          <m.button
            type="button"
            onClick={openCreateEntry}
            className="ws-button-primary flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-semibold sm:h-11 sm:w-auto sm:px-4"
            aria-label={t("topbar.newEntry")}
            title={t("topbar.newEntry")}
          >
            <Plus size={17} strokeWidth={1.8} />
            <span className="hidden sm:inline">{t("topbar.newEntry")}</span>
          </m.button>
        </div>
      </div>
      <div className="mx-auto hidden w-full max-w-[94rem] lg:block"><WorkspaceNavigation /></div>
    </header>
  );
}
