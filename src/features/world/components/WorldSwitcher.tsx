import { Check, ChevronDown, Link2, Pencil, Plus, Search, Settings2, Unlink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../../shared/i18n";
import { useSoftDialog } from "../../../shared/components/softDialogContext";
import { useManuscriptStore } from "../../manuscript/stores/useManuscriptStore";
import { getActiveManuscript, getManuscriptWorldIds } from "../../manuscript/manuscriptWorlds";
import { useWorldRegistryStore } from "../stores/useWorldRegistryStore";
import { useWorldStore } from "../stores/useWorldStore";
import { createWorld, initializeWorldRegistry, saveActiveWorld, switchWorld } from "../worldWorkspace";

/** 顶部栏世界切换下拉菜单组件，支持搜索、切换、新建与重命名当前世界。 */
export function WorldSwitcher() {
  const { t } = useI18n();
  const dialog = useSoftDialog();
  const navigate = useNavigate();
  const worlds = useWorldRegistryStore((state) => state.worlds);
  const activeWorldId = useWorldRegistryStore((state) => state.activeWorldId);
  const profile = useWorldStore((state) => state.profile);
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const activeManuscriptId = useManuscriptStore((state) => state.activeManuscriptId);
  const activeManuscriptByWorld = useManuscriptStore((state) => state.activeManuscriptByWorld);
  const linkWorldToManuscript = useManuscriptStore((state) => state.linkWorldToManuscript);
  const unlinkWorldFromManuscript = useManuscriptStore((state) => state.unlinkWorldFromManuscript);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void initializeWorldRegistry().catch(() => setError(t("worlds.switchFailed")));
  }, [t]);
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const search = menuRef.current?.querySelector<HTMLInputElement>('input[type="search"]');
      (search ?? menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"]'))?.focus();
    });
    /** 点击组件外部区域时关闭下拉菜单。 */
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    /** 按下 Escape 键时关闭菜单并将焦点还原到触发按钮。 */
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

  /** 处理下拉菜单内的上下方向键焦点导航。 */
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

  /** 切换到选中的目标世界并关闭菜单。 */
  async function change(id: string) {
    if (id === activeWorldId) {
      setOpen(false);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await switchWorld(id);
      setOpen(false);
    } catch {
      setError(t("worlds.switchFailed"));
    } finally {
      setBusy(false);
    }
  }

  /** 通过弹窗输入名称与描述来创建新世界。 */
  async function add() {
    const name = await dialog.prompt({ message: t("worlds.namePrompt"), confirmLabel: t("common.create") });
    if (!name?.trim()) return;
    const description = await dialog.prompt({ message: t("worlds.descriptionPrompt"), confirmLabel: t("common.continue"), defaultValue: "", allowEmpty: true });
    if (description === null) return;
    setBusy(true);
    setError("");
    try {
      await createWorld(name, description);
      setOpen(false);
    } catch {
      setError(t("worlds.createFailed"));
    } finally {
      setBusy(false);
    }
  }

  /** 弹窗重命名当前活跃世界并保存。 */
  async function renameActiveWorld() {
    if (!active) return;
    const name = await dialog.prompt({
      title: t("worlds.renameWorld"),
      message: t("worlds.renameWorldPrompt"),
      defaultValue: activeName,
      confirmLabel: t("common.rename"),
    });
    if (!name?.trim() || name.trim() === activeName) return;
    setBusy(true);
    setError("");
    try {
      useWorldStore.getState().updateProfile(name.trim(), profile.description);
      await saveActiveWorld();
      setOpen(false);
    } catch {
      setError(t("worlds.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  const active = worlds.find((world) => world.id === activeWorldId);
  const activeName = active?.name ?? profile.name;
  const activeManuscript = getActiveManuscript(manuscripts, activeManuscriptId, activeManuscriptByWorld, activeWorldId);
  const linkedWorldIdSet = new Set(activeManuscript ? getManuscriptWorldIds(activeManuscript) : []);
  const available = worlds
    .filter((world) => !world.archived)
    .filter((world) => `${world.name} ${world.description}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => Number(b.id === activeWorldId) - Number(a.id === activeWorldId) || b.updatedAt.localeCompare(a.updatedAt));
  const linkedWorlds = activeManuscript ? available.filter((world) => linkedWorldIdSet.has(world.id)) : available;
  const unlinkedWorlds = activeManuscript ? available.filter((world) => !linkedWorldIdSet.has(world.id)) : [];

  /** 将共享世界库中的已有世界关联到当前书稿并切换为活跃世界。 */
  async function linkAndSwitch(worldId: string) {
    if (!activeManuscript) {
      await change(worldId);
      return;
    }
    setBusy(true);
    setError("");
    try {
      linkWorldToManuscript(activeManuscript.id, worldId);
      await switchWorld(worldId);
      setOpen(false);
    } catch {
      setError(t("worlds.switchFailed"));
    } finally {
      setBusy(false);
    }
  }

  /** 从当前书稿中移除与某世界的关联，若移除的是当前活跃世界则切换到同书稿内其他世界。 */
  async function detachWorld(worldId: string) {
    if (!activeManuscript || linkedWorlds.length <= 1) return;
    unlinkWorldFromManuscript(activeManuscript.id, worldId);
    if (worldId === activeWorldId) {
      const nextWorld = linkedWorlds.find((item) => item.id !== worldId);
      if (nextWorld) await change(nextWorld.id);
    }
  }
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
        className="group flex h-10 w-10 items-center justify-center gap-2 rounded-xl text-left transition hover:bg-[var(--surface-muted)] disabled:opacity-50 md:w-auto md:max-w-64 md:justify-start md:px-2.5"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t("worlds.switchWorld")}: ${activeName}`}
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent-strong)] md:hidden" aria-hidden="true">{activeName.trim().slice(0, 1).toLocaleUpperCase() || "·"}</span>
        <span className="ws-display hidden min-w-0 flex-1 truncate text-base font-semibold text-[var(--text)] md:block">{activeName}</span>
        <ChevronDown size={15} className={`hidden shrink-0 text-[var(--text-faint)] transition md:block ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <div ref={menuRef} role="menu" aria-label={t("worlds.switchWorld")} onKeyDown={handleMenuKeyDown} className="ws-dropdown-surface ws-popover-enter fixed left-2 right-2 top-[4.25rem] z-50 overflow-hidden p-1.5 md:absolute md:left-0 md:right-auto md:top-[calc(100%+.55rem)] md:w-80">
          <p className="px-3 py-2 text-[.65rem] font-bold uppercase tracking-[.18em] text-[var(--text-faint)]">{t("worlds.switchWorld")}</p>
          {worlds.filter((world) => !world.archived).length > 5 ? <label className="mx-2 mb-1 flex h-9 items-center gap-2 rounded-xl bg-[var(--surface-muted)] px-3"><Search size={14} className="text-[var(--text-faint)]" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("worlds.search")} className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label> : null}
          {error ? <p role="alert" className="mx-2 mb-1 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">{error}</p> : null}
          <div className="max-h-72 overflow-y-auto">
            {activeManuscript && linkedWorlds.length ? (
              <p className="px-3 py-1 text-[10px] font-semibold text-[var(--text-faint)]">
                {t("worlds.inManuscript", { title: activeManuscript.title })}
              </p>
            ) : null}
            {linkedWorlds.map((world) => (
              <div key={world.id} className="flex items-center gap-1">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={world.id === activeWorldId}
                  onClick={() => void change(world.id)}
                  className="ws-dropdown-item flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5 text-left"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent-strong)]">{world.name.trim().slice(0, 1).toLocaleUpperCase() || "·"}</span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm text-[var(--text)]">{world.name}</b>
                    <span className="mt-0.5 block truncate text-xs text-[var(--text-faint)]">{world.description || t("worlds.noDescription")}</span>
                  </span>
                  {world.id === activeWorldId ? <Check size={16} className="mt-1 shrink-0 text-[var(--accent)]" /> : null}
                </button>
                {activeManuscript && linkedWorlds.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => void detachWorld(world.id)}
                    className="mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                    aria-label={t("worlds.unlinkFromManuscript", { name: world.name })}
                    title={t("worlds.unlinkFromManuscript", { name: world.name })}
                  >
                    <Unlink size={13} />
                  </button>
                ) : null}
              </div>
            ))}
            {activeManuscript && unlinkedWorlds.length ? (
              <>
                <p className="mt-1 border-t border-[var(--border)] px-3 pt-2 pb-1 text-[10px] font-semibold text-[var(--text-faint)]">
                  {t("worlds.sharedLibrary")}
                </p>
                {unlinkedWorlds.map((world) => (
                  <button
                    key={world.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={false}
                    onClick={() => void linkAndSwitch(world.id)}
                    className="ws-dropdown-item flex w-full items-start gap-3 px-3 py-2.5 text-left"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-muted)] text-xs font-semibold text-[var(--text-muted)]">{world.name.trim().slice(0, 1).toLocaleUpperCase() || "·"}</span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-sm text-[var(--text)]">{world.name}</b>
                      <span className="mt-0.5 block truncate text-xs text-[var(--text-faint)]">{t("worlds.clickToLinkManuscript")}</span>
                    </span>
                    <Link2 size={14} className="mt-1.5 shrink-0 text-[var(--accent)]" />
                  </button>
                ))}
              </>
            ) : null}
            {!available.length ? <p className="px-3 py-6 text-center text-xs text-[var(--text-faint)]">{t("worlds.noMatches")}</p> : null}
          </div>
          <div className="mt-1 grid grid-cols-3 gap-1 border-t border-[var(--border)] pt-1.5">
            <button type="button" onClick={() => void add()} aria-label={t("worlds.createWorld")} className="group ws-dropdown-item relative flex h-10 items-center justify-center">
              <Plus size={15} /><span className="ws-icon-tooltip">{t("worlds.createWorld")}</span>
            </button>
            <button type="button" onClick={() => void renameActiveWorld()} aria-label={t("worlds.renameWorld")} className="group ws-dropdown-item relative flex h-10 items-center justify-center">
              <Pencil size={15} /><span className="ws-icon-tooltip">{t("worlds.renameWorld")}</span>
            </button>
            <button type="button" onClick={() => { setOpen(false); navigate("/settings"); }} aria-label={t("worlds.title")} className="group ws-dropdown-item relative flex h-10 items-center justify-center">
              <Settings2 size={15} /><span className="ws-icon-tooltip">{t("worlds.title")}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
