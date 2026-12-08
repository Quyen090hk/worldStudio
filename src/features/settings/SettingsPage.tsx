import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  BookOpenText,
  CheckCircle2,
  ChevronDown,
  Database,
  Download,
  FileInput,
  FileJson,
  Folder,
  Globe2,
  HeartPulse,
  LibraryBig,
  LoaderCircle,
  ShieldCheck,
  Upload,
} from "lucide-react";

import { MotionPage } from "../../shared/components/MotionPage";
import { useSoftDialog } from "../../shared/components/softDialogContext";
import { useI18n } from "../../shared/i18n";
import { useAssetStore } from "../assets/stores/useAssetStore";
import { useCanvasStore } from "../canvas/stores/useCanvasStore";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { useRelationshipStore } from "../graph/stores/useRelationshipStore";
import { useMapStore } from "../map/stores/useMapStore";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { getActiveManuscript } from "../manuscript/manuscriptWorlds";
import type { Manuscript } from "../manuscript/types";
import { waitForManuscriptStateWrites } from "../manuscript/stores/normalizedManuscriptStateStorage";
import { useWorldStore } from "../world/stores/useWorldStore";
import { WorldManagementPanel } from "../world/components/WorldManagementPanel";
import { saveActiveWorld } from "../world/worldWorkspace";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import type { WorldProfile } from "../world/types";
import {
  MAX_WORLD_DESCRIPTION_LENGTH,
  MAX_WORLD_NAME_LENGTH,
} from "../world/worldModel";
import {
  MAX_BACKUP_FILE_BYTES,
  WorkspaceBackupError,
  createWorkspaceBackup,
  parseWorkspaceBackup,
  remapWorkspaceBackupWorld,
  restoreWorkspaceBackup,
  serializeWorkspaceBackup,
} from "./workspaceBackup";
import { DataHealthPanel } from "./components/DataHealthPanel";
import { ContentImportWizard } from "./components/ContentImportWizard";
import { LocalWorkspaceDirectoryPanel } from "./components/LocalWorkspaceDirectoryPanel";

type BusyAction = "export" | "import" | null;
type Notice = { tone: "success" | "error"; message: string };

const settingsSections = [
  { id: "workspace", label: "settings.worldIdentity", icon: Globe2 },
  { id: "local-directory", label: "localDirectory.title", icon: Folder },
  { id: "worlds", label: "worlds.title", icon: LibraryBig },
  { id: "data-safety", label: "settings.dataSafety", icon: ShieldCheck },
  { id: "content-import", label: "contentImport.title", icon: FileInput },
  { id: "data-health", label: "settings.healthTitle", icon: HeartPulse },
] as const;

/** 设置页侧边分区锚点导航组件，随页面滚动自动高亮当前可见分区。 */
function SettingsNavigation() {
  const { t } = useI18n();
  const [activeSection, setActiveSection] = useState<string>("workspace");

  useEffect(() => {
    let frame = 0;
    /** 根据滚动位置与视口底部状态计算当前激活的设置分区 ID。 */
    const updateSection = () => {
      frame = 0;
      const headerHeight = document.querySelector(".ws-topbar")?.getBoundingClientRect().height ?? 108;
      let current: string = settingsSections[0].id;
      for (const section of settingsSections) {
        const element = document.getElementById(section.id);
        if (element && element.getBoundingClientRect().top <= headerHeight + 40) current = section.id;
      }
      const atPageEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (atPageEnd) {
        const linkedSection = settingsSections.find((section) => `#${section.id}` === window.location.hash);
        const linkedTop = linkedSection ? document.getElementById(linkedSection.id)?.getBoundingClientRect().top : undefined;
        current = linkedSection && linkedTop !== undefined && linkedTop >= headerHeight && linkedTop < window.innerHeight
          ? linkedSection.id
          : settingsSections[settingsSections.length - 1].id;
      }
      setActiveSection(current);
    };
    /** 通过动画帧节流调度激活分区的重算。 */
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateSection);
    };
    updateSection();
    window.addEventListener("scroll", scheduleUpdate, { passive: true, capture: true });
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("hashchange", scheduleUpdate);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleUpdate, true);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("hashchange", scheduleUpdate);
    };
  }, []);

  return (
    <nav
      aria-label={t("settings.sectionNavigation")}
      className="min-w-0 self-start xl:sticky"
      style={{ top: "calc(var(--workspace-header-height, 108px) + 24px)" }}
    >
      <p className="mb-3 hidden px-3 text-xs font-medium text-[var(--text-faint)] xl:block">{t("settings.sectionNavigation")}</p>
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--border)] pb-3 xl:flex-col xl:overflow-visible xl:border-0 xl:pb-0">
        {settingsSections.map(({ id, label, icon: Icon }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={activeSection === id ? "location" : undefined}
            className={`flex min-h-10 shrink-0 items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-[0.8125rem] font-medium transition-colors ${activeSection === id ? "bg-[var(--accent-soft)] text-[var(--accent-strong)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"}`}
          >
            <Icon size={16} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">{t(label)}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}

/** 当前世界名称与描述的编辑表单组件。 */
function WorldProfileForm({
  profile,
  status,
  onDirty,
  onSaving,
  onSaved,
  onError,
}: {
  profile: WorldProfile;
  status: "idle" | "saving" | "saved" | "error";
  onDirty: () => void;
  onSaving: () => void;
  onSaved: () => void;
  onError: () => void;
}) {
  const { t } = useI18n();
  const updateProfile = useWorldStore((state) => state.updateProfile);
  const [name, setName] = useState(profile.name);
  const [description, setDescription] = useState(profile.description);
  const [saving, setSaving] = useState(false);

  /** 提交保存世界名称与描述并持久化活跃世界。 */
  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    if (saving) return;
    setSaving(true);
    onSaving();
    try {
      updateProfile(name, description);
      await saveActiveWorld();
      onSaved();
    } catch {
      onError();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void saveProfile(event)} className="mt-6 grid gap-5">
      <label className="block">
        <span className="ws-field-label">
          {t("settings.worldName")}
        </span>
        <input
          value={name}
          maxLength={MAX_WORLD_NAME_LENGTH}
          onChange={(event) => {
            setName(event.target.value);
            onDirty();
          }}
          required
          className="ws-input mt-2 h-11 w-full rounded-[var(--radius-control)] px-3 text-sm"
          placeholder={t("settings.worldNamePlaceholder")}
        />
      </label>

      <label className="block">
        <span className="ws-field-label">
          {t("settings.worldDescription")}
        </span>
        <textarea
          value={description}
          maxLength={MAX_WORLD_DESCRIPTION_LENGTH}
          onChange={(event) => {
            setDescription(event.target.value);
            onDirty();
          }}
          rows={4}
          className="ws-input mt-2 w-full resize-y rounded-[var(--radius-control)] px-3 py-2.5 text-sm leading-6"
          placeholder={t("settings.worldDescriptionPlaceholder")}
        />
        <span aria-hidden="true" className="mt-1.5 block text-right text-xs tabular-nums text-[var(--text-faint)]">
          {description.length}/{MAX_WORLD_DESCRIPTION_LENGTH}
        </span>
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
        <p role="status" className={`min-h-5 text-xs ${status === "error" ? "text-red-600 dark:text-red-300" : "text-emerald-600 dark:text-emerald-300"}`}>
          {status === "saved" ? t("settings.worldProfileSaved") : status === "error" ? t("worlds.actionFailed") : null}
        </p>
        <button
          type="submit"
          disabled={!name.trim() || saving}
          className="ws-button-primary ml-auto flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] px-4 text-sm font-semibold"
        >
          {saving ? <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          {t("settings.saveWorldProfile")}
        </button>
      </div>
    </form>
  );
}

/** 当前关联手稿标题的重命名表单组件。 */
function ManuscriptProfileForm({ manuscript }: { manuscript: Manuscript }) {
  const { t } = useI18n();
  const updateManuscript = useManuscriptStore((state) => state.updateManuscript);
  const [title, setTitle] = useState(manuscript.title);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  /** 提交修改手稿标题并等待持久化完成。 */
  async function saveTitle(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || status === "saving") return;
    setStatus("saving");
    try {
      updateManuscript(manuscript.id, { title: title.trim() });
      await waitForManuscriptStateWrites();
      setTitle(title.trim());
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <form onSubmit={(event) => void saveTitle(event)} className="mt-5">
      <label className="block">
        <span className="ws-field-label">{t("manuscript.workTitle")}</span>
        <input
          value={title}
          onChange={(event) => { setTitle(event.target.value); setStatus("idle"); }}
          required
          className="ws-input mt-2 h-11 w-full rounded-[var(--radius-control)] px-3 text-sm"
        />
      </label>
      <div className="mt-4 flex min-h-11 flex-wrap items-center justify-between gap-3">
        <span role="status" className={`text-xs ${status === "error" ? "text-red-600 dark:text-red-300" : "text-emerald-600 dark:text-emerald-300"}`}>
          {status === "saved" ? t("manuscript.titleSaved") : status === "error" ? t("worlds.actionFailed") : null}
        </span>
        <button type="submit" disabled={!title.trim() || status === "saving"} className="ws-button-secondary ml-auto flex min-h-10 items-center gap-2 rounded-[var(--radius-control)] px-4 text-sm font-semibold">
          {status === "saving" ? <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          {t("common.rename")}
        </button>
      </div>
    </form>
  );
}

/** 将工作区备份导出或恢复异常转换为本地化提示文案。 */
function backupErrorMessage(error: unknown, t: (key: string) => string) {
  if (error instanceof WorkspaceBackupError) {
    if (error.code === "unsupported-version")
      return t("settings.unsupportedBackup");
    if (error.code === "image-too-large")
      return t("settings.invalidMapImage");
    if (error.code === "asset-too-large")
      return t("settings.invalidAssetFile");
    return t("settings.invalidBackup");
  }
  return t("settings.backupOperationFailed");
}

/** 工作区设置页面，集成世界信息、本地目录同步、多世界管理、备份恢复、内容导入与数据健康检查。 */
export function SettingsPage() {
  const { t } = useI18n();
  const dialog = useSoftDialog();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [profileSave, setProfileSave] = useState<{ worldId: string; status: "idle" | "saving" | "saved" | "error" }>({ worldId: "", status: "idle" });
  const worldProfile = useWorldStore((state) => state.profile);
  const activeWorldId = useWorldRegistryStore((state) => state.activeWorldId);
  const profileStatus = profileSave.worldId === activeWorldId ? profileSave.status : "idle";
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const activeManuscriptId = useManuscriptStore((state) => state.activeManuscriptId);
  const activeManuscriptByWorld = useManuscriptStore((state) => state.activeManuscriptByWorld);
  const activeManuscript = getActiveManuscript(manuscripts, activeManuscriptId, activeManuscriptByWorld, activeWorldId);
  const entryCount = useEntryStore((state) => state.entries.length);
  const relationshipCount = useRelationshipStore(
    (state) => state.relationships.length,
  );
  const timelineCount = useTimelineStore((state) => state.items.length);
  const mapCount = useMapStore((state) => state.maps.length);
  const assetCount = useAssetStore((state) => state.assets.length);
  const canvasCardCount = useCanvasStore((state) => state.cards.length);

  /** 打包当前世界工作区完整备份并触发浏览器 JSON 文件下载。 */
  async function exportBackup() {
    setBusy("export");
    setNotice(null);
    try {
      const backup = await createWorkspaceBackup();
      const blob = new Blob([serializeWorkspaceBackup(backup)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      const safeWorldName = backup.data.world.name
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48);
      anchor.download = `world-studio-${safeWorldName || "backup"}-${backup.exportedAt.slice(0, 10)}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setNotice({ tone: "success", message: t("settings.exportSuccess") });
    } catch (error) {
      setNotice({
        tone: "error",
        message: backupErrorMessage(error, t),
      });
    } finally {
      setBusy(null);
    }
  }

  /** 读取并校验单世界备份文件，经二次确认后覆盖恢复当前世界工作区。 */
  async function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setNotice({ tone: "error", message: t("settings.backupTooLarge") });
      return;
    }

    setBusy("import");
    setNotice(null);
    try {
      const backup = parseWorkspaceBackup(await file.text());
      const confirmed = await dialog.confirm({
        message: t("settings.importConfirm", {
          world: backup.data.world.name,
          entries: backup.data.entries.length,
          maps: backup.data.atlas.maps.length,
        }),
        danger: true,
      });
      if (!confirmed) return;

      await saveActiveWorld();
      await restoreWorkspaceBackup(activeWorldId ? remapWorkspaceBackupWorld(backup, activeWorldId) : backup, {
        targetWorldId: activeWorldId,
        commit: saveActiveWorld,
        rollback: saveActiveWorld,
      });
      setNotice({ tone: "success", message: t("settings.importSuccess") });
    } catch (error) {
      setNotice({
        tone: "error",
        message: backupErrorMessage(error, t),
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <MotionPage className="mx-auto max-w-[82rem] space-y-6 pb-12 pt-2">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-6">
        <div>
          <h1 className="ws-page-heading">{t("nav.settings")}</h1>
          <p className="ws-page-description mt-2 max-w-xl">{t("settings.pageDescription")}</p>
        </div>
        <div className="flex min-w-0 max-w-full items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-xs text-[var(--text-muted)]">
          <Globe2 size={15} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="max-w-64 truncate" title={worldProfile.name}>{worldProfile.name}</span>
        </div>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[11.5rem_minmax(0,1fr)] xl:gap-8">
        <SettingsNavigation />
        <div className="ws-settings-content min-w-0 space-y-6">
      <section id="workspace" aria-labelledby="settings-world-profile-heading" className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="min-w-0 space-y-5">
          <div className="ws-compact-surface ws-panel-padding">
            <h2 id="settings-world-profile-heading" className="text-lg font-semibold tracking-tight">{t("settings.worldIdentity")}</h2>
            <p className="mt-1.5 text-sm leading-6 text-[var(--text-muted)]">{t("settings.worldProfileHelp")}</p>
            <WorldProfileForm
              key={activeWorldId}
              profile={worldProfile}
              status={profileStatus}
              onDirty={() => setProfileSave({ worldId: activeWorldId, status: "idle" })}
              onSaving={() => setProfileSave({ worldId: activeWorldId, status: "saving" })}
              onSaved={() => setProfileSave({ worldId: activeWorldId, status: "saved" })}
              onError={() => setProfileSave({ worldId: activeWorldId, status: "error" })}
            />
          </div>

          {activeManuscript ? <div className="ws-compact-surface ws-panel-padding">
            <div className="flex items-center gap-2.5"><BookOpenText size={18} className="text-[var(--text-muted)]" aria-hidden="true" /><h2 className="text-lg font-semibold tracking-tight">{t("manuscript.eyebrow")}</h2></div>
            <p className="mt-1.5 text-sm leading-6 text-[var(--text-muted)]">{t("manuscript.sharedAcrossWorlds")}</p>
            <ManuscriptProfileForm key={activeManuscript.id} manuscript={activeManuscript} />
          </div> : null}
        </div>
        <aside className="rounded-[var(--radius-surface)] border border-[var(--border)] bg-[var(--surface-muted)]/40 p-5" aria-labelledby="settings-overview-heading">
          <div className="flex items-center gap-2"><Activity size={16} className="text-[var(--text-faint)]" aria-hidden="true" /><h2 id="settings-overview-heading" className="text-sm font-semibold">{t("settings.overviewTitle")}</h2></div>
          <dl className="mt-4 divide-y divide-[var(--border)]">
            {[[t("settings.entries"), entryCount], [t("settings.relationships"), relationshipCount], [t("settings.timelineRecords"), timelineCount], [t("settings.maps"), mapCount], [t("settings.assets"), assetCount], [t("settings.canvasCards"), canvasCardCount]].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3 py-3 text-[0.8125rem]">
                <dt className="text-[var(--text-muted)]">{label}</dt>
                <dd className="font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </section>

      <div id="local-directory"><LocalWorkspaceDirectoryPanel /></div>

      <div id="worlds"><WorldManagementPanel /></div>

      <section id="data-safety" aria-labelledby="settings-backup-heading">
        <div className="ws-compact-surface ws-panel-padding">
          <div className="flex items-start gap-4">
            <span className="ws-section-icon">
              <Database size={18} strokeWidth={1.7} />
            </span>
            <div>
              <h2 id="settings-backup-heading" className="text-lg font-semibold tracking-tight text-[var(--text)]">
                {t("settings.dataSafety")}
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--text-muted)]">
                {t("settings.backupDescription")}
              </p>
            </div>
          </div>

          <input
            id="ws-import-current-world"
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={importBackup}
            className="hidden"
          />
          <div className="mt-6 flex flex-wrap gap-3">
            <button id="ws-export-current-world" type="button" onClick={exportBackup} disabled={busy !== null} className="ws-button-primary flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] px-4 text-sm font-semibold disabled:opacity-50"><Download size={16} />{busy === "export" ? t("settings.exporting") : t("settings.exportBackup")}</button>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy !== null} className="ws-button-secondary flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] px-4 text-sm font-semibold disabled:opacity-50"><Upload size={16} />{busy === "import" ? t("settings.importing") : t("settings.importBackup")}</button>
          </div>

          {notice ? (
            <div
              role="status"
              className={`mt-4 flex items-start gap-2 rounded-[var(--radius-control)] px-4 py-3 text-sm ${
                notice.tone === "success"
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                  : "bg-red-500/10 text-red-600 dark:text-red-300"
              }`}
            >
              {notice.tone === "success" ? (
                <CheckCircle2 className="mt-0.5 shrink-0" size={16} />
              ) : (
                <AlertTriangle className="mt-0.5 shrink-0" size={16} />
              )}
              <span>{notice.message}</span>
            </div>
          ) : null}
          <details className="group mt-6 border-t border-[var(--border)] pt-4"><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 text-[0.8125rem] font-medium text-[var(--text-muted)]"><ShieldCheck size={15} className="text-[var(--accent)]" aria-hidden="true" />{t("settings.backupContents")}<ChevronDown size={15} className="ml-auto" aria-hidden="true" /></summary><ul className="mt-4 grid gap-x-5 gap-y-2 text-xs leading-5 text-[var(--text-muted)] sm:grid-cols-2">
            {[
              t("settings.contentWorld"),
              t("settings.contentEntries"),
              t("settings.contentGraph"),
              t("settings.contentTimeline"),
              t("settings.contentMaps"),
              t("settings.contentAssets"),
              t("settings.contentCanvas"),
              t("settings.contentSettings"),
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <FileJson
                  size={15}
                  className="mt-0.5 shrink-0 text-[var(--accent)]"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul></details>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
            <button type="button" onClick={() => document.getElementById("ws-export-all-worlds")?.click()} className="ws-button-secondary min-h-10 rounded-[var(--radius-control)] px-4 text-xs font-semibold">{t("worlds.exportAll")}</button>
            <button type="button" onClick={() => document.getElementById("ws-import-all-worlds")?.click()} className="ws-button-secondary min-h-10 rounded-[var(--radius-control)] px-4 text-xs font-semibold">{t("worlds.importAll")}</button>
          </div>
          <p className="mt-4 max-w-2xl text-xs leading-5 text-[var(--text-faint)]">
            {t("settings.localReminder")}
          </p>
        </div>
      </section>

      <div id="content-import"><ContentImportWizard /></div>

      <div id="data-health"><DataHealthPanel /></div>
        </div>
      </div>
    </MotionPage>
  );
}
