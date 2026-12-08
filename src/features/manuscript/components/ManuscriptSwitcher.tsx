import { BookOpenText, Check, ChevronDown, Pencil, Plus, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useSoftDialog } from "../../../shared/components/softDialogContext";
import { useI18n } from "../../../shared/i18n";
import { useWorldRegistryStore } from "../../world/stores/useWorldRegistryStore";
import { switchManuscript } from "../../world/worldWorkspace";
import { getActiveManuscript, getManuscriptWorldIds } from "../manuscriptWorlds";
import { useManuscriptStore } from "../stores/useManuscriptStore";

/** 顶部栏书稿切换器：展示当前活跃书稿（顶层容器），支持搜索、切换、新建与重命名书稿。 */
export function ManuscriptSwitcher() {
  const { t } = useI18n();
  const dialog = useSoftDialog();
  const navigate = useNavigate();
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const activeManuscriptId = useManuscriptStore((state) => state.activeManuscriptId);
  const activeManuscriptByWorld = useManuscriptStore((state) => state.activeManuscriptByWorld);
  const createManuscript = useManuscriptStore((state) => state.createManuscript);
  const updateManuscript = useManuscriptStore((state) => state.updateManuscript);
  const createNode = useManuscriptStore((state) => state.createNode);
  const activeWorldId = useWorldRegistryStore((state) => state.activeWorldId);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeManuscript = getActiveManuscript(
    manuscripts,
    activeManuscriptId,
    activeManuscriptByWorld,
    activeWorldId,
  );
  const activeTitle = activeManuscript?.title ?? t("manuscript.noActiveWork");

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const search = menuRef.current?.querySelector<HTMLInputElement>('input[type="search"]');
      (search ?? menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"]'))?.focus();
    });
    /** 点击组件外部时收起书稿菜单。 */
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    /** 按下 Escape 键时关闭菜单并将焦点返回触发按钮。 */
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  /** 支持在书稿菜单项间通过上下方向键移动焦点。 */
  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
    if (!items.length) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    const nextIndex = event.key === "ArrowDown"
      ? (currentIndex + 1 + items.length) % items.length
      : (currentIndex - 1 + items.length) % items.length;
    items[nextIndex]?.focus();
  }

  /** 切换至选中的书稿并在必要时联动切换到该书稿包含的首个世界。 */
  async function selectManuscript(manuscriptId: string) {
    if (manuscriptId === activeManuscript?.id) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await switchManuscript(manuscriptId);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  /** 弹窗输入标题新建一部包含当前活跃世界的书稿。 */
  async function addManuscript() {
    const title = await dialog.prompt({
      title: t("manuscript.newWork"),
      message: t("manuscript.newWorkPrompt"),
      placeholder: t("manuscript.titleLabel"),
      confirmLabel: t("common.create"),
    });
    if (!title?.trim()) return;
    const manuscriptId = createManuscript(activeWorldId, title.trim());
    createNode(manuscriptId, null, "chapter", t("manuscript.firstChapter"));
    setOpen(false);
    navigate("/manuscript");
  }

  /** 弹窗重命名当前选中的书稿。 */
  async function renameCurrentManuscript() {
    if (!activeManuscript) return;
    const title = await dialog.prompt({
      title: t("manuscript.renameWork"),
      message: t("manuscript.renameWorkPrompt"),
      defaultValue: activeManuscript.title,
      placeholder: t("manuscript.titleLabel"),
    });
    if (!title?.trim() || title.trim() === activeManuscript.title) return;
    updateManuscript(activeManuscript.id, { title: title.trim() });
    setOpen(false);
  }

  const normalized = query.trim().toLocaleLowerCase();
  const visible = manuscripts
    .filter((item) => !normalized || `${item.title} ${item.synopsis}`.toLocaleLowerCase().includes(normalized))
    .sort((a, b) => Number(b.id === activeManuscript?.id) - Number(a.id === activeManuscript?.id) || b.updatedAt.localeCompare(a.updatedAt));

  return (
    <div ref={rootRef} className="relative min-w-0 shrink-0">
      <button
        ref={triggerRef}
        type="button"
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="group flex h-10 w-10 items-center justify-center gap-2 rounded-xl text-left transition hover:bg-[var(--surface-muted)] disabled:opacity-50 md:w-auto md:max-w-52 md:justify-start md:px-2.5"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t("manuscript.switchWork")}: ${activeTitle}`}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-muted)] text-[var(--text-muted)] md:hidden" aria-hidden="true">
          <BookOpenText size={15} />
        </span>
        <BookOpenText size={14} className="hidden shrink-0 text-[var(--text-faint)] md:block" aria-hidden="true" />
        <span className="ws-display hidden min-w-0 flex-1 truncate text-base font-semibold text-[var(--text)] md:block">{activeTitle}</span>
        <ChevronDown size={15} className={`hidden shrink-0 text-[var(--text-faint)] transition md:block ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("manuscript.switchWork")}
          onKeyDown={handleMenuKeyDown}
          className="ws-dropdown-surface ws-popover-enter fixed left-2 right-2 top-[4.25rem] z-50 overflow-hidden p-1.5 md:absolute md:left-0 md:right-auto md:top-[calc(100%+.55rem)] md:w-80"
        >
          <p className="px-3 py-2 text-[.65rem] font-bold uppercase tracking-[.18em] text-[var(--text-faint)]">
            {t("manuscript.switchWork")}
          </p>
          {manuscripts.length > 5 ? (
            <label className="mx-2 mb-1 flex h-9 items-center gap-2 rounded-xl bg-[var(--surface-muted)] px-3">
              <Search size={14} className="text-[var(--text-faint)]" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("manuscript.searchWork")}
                className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              />
            </label>
          ) : null}
          <div className="max-h-72 overflow-y-auto">
            {visible.map((item) => {
              const worldCount = getManuscriptWorldIds(item).length;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={item.id === activeManuscript?.id}
                  onClick={() => void selectManuscript(item.id)}
                  className="ws-dropdown-item flex w-full items-start gap-3 px-3 py-2.5 text-left"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-muted)] text-[var(--accent)]">
                    <BookOpenText size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm text-[var(--text)]">{item.title}</b>
                    <span className="mt-0.5 block truncate text-xs text-[var(--text-faint)]">
                      {t("manuscript.worldCount", { count: worldCount })}
                    </span>
                  </span>
                  {item.id === activeManuscript?.id ? <Check size={16} className="mt-1 shrink-0 text-[var(--accent)]" /> : null}
                </button>
              );
            })}
            {!visible.length ? (
              <p className="px-3 py-6 text-center text-xs text-[var(--text-faint)]">
                {t("manuscript.noActiveWork")}
              </p>
            ) : null}
          </div>
          <div className="mt-1 grid grid-cols-2 gap-1 border-t border-[var(--border)] pt-1.5">
            <button
              type="button"
              onClick={() => void addManuscript()}
              className="ws-dropdown-item flex h-10 items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text)]"
            >
              <Plus size={14} />
              <span>{t("manuscript.newWork")}</span>
            </button>
            <button
              type="button"
              disabled={!activeManuscript}
              onClick={() => void renameCurrentManuscript()}
              className="ws-dropdown-item flex h-10 items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] disabled:opacity-40"
            >
              <Pencil size={13} />
              <span>{t("manuscript.renameWork")}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
