import { CheckCircle2, Folder, FolderCheck, RefreshCw, ShieldAlert, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "../../../shared/i18n";
import { useWorldRegistryStore } from "../../world/stores/useWorldRegistryStore";
import { parseReadableMarkdown } from "../workspaceReadableMirror";
import { chooseLocalWorkspaceDirectory, DEFAULT_LOCAL_METADATA, DEFAULT_LOCAL_SETTINGS, disconnectLocalWorkspaceDirectory, getLocalDirectoryStatus, getLocalSyncMetadata, getLocalSyncSettings, inspectLocalWorkspaceDirectory, LOCAL_SYNC_EVENT, LocalSyncReviewRequired, reconnectLocalWorkspaceDirectory, syncWorkspaceToLocalDirectory, updateLocalSyncSettings, type LocalDirectoryStatus, type LocalSyncInspection, type LocalSyncMetadata, type LocalSyncResolution, type LocalSyncSettings } from "../localWorkspaceDirectory";

type Notice = { tone: "success" | "error"; message: string } | null;

/** 将可读镜像 Markdown 文本格式化为便于冲突对比的精简视图文本。 */
function comparisonText(value: string | null | undefined) {
  if (value === null || value === undefined) return null;
  try {
    const { title, body, metadata } = parseReadableMarkdown(value);
    const fields = ["summary", "synopsis", "status", "tags", "properties"].filter((key) => metadata[key] && (!Array.isArray(metadata[key]) || (metadata[key] as unknown[]).length));
    return [`# ${title}`, ...fields.map((key) => `${key}: ${JSON.stringify(metadata[key])}`), "", body].join("\n");
  } catch { return value; }
}

/** 按当前活跃世界挂载本地目录同步面板并在切换世界时重置状态。 */
export function LocalWorkspaceDirectoryPanel() {
  const worldId = useWorldRegistryStore((state) => state.activeWorldId);
  return <DirectoryPanel key={worldId} worldId={worldId} />;
}

/** 本地工作区目录连接、同步配置与冲突审查面板组件。 */
function DirectoryPanel({ worldId }: { worldId: string }) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<LocalDirectoryStatus>({ state: "disconnected" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [metadata, setMetadata] = useState<LocalSyncMetadata>(DEFAULT_LOCAL_METADATA);
  const [settings, setSettings] = useState<LocalSyncSettings>(DEFAULT_LOCAL_SETTINGS);
  const [inspection, setInspection] = useState<LocalSyncInspection | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, LocalSyncResolution>>({});
  const ready = status.state === "ready";
  const folderName = status.state === "ready" || status.state === "permission-required" ? status.name : null;
  const working = busy || metadata.syncing;
  /** 按当前界面语言格式化 ISO 时间字符串。 */
  const date = (value: string) => new Date(value).toLocaleString(locale);

  useEffect(() => {
    let active = true;
    let revision = 0;
    /** 异步拉取本地目录权限状态、同步元数据与同步设置。 */
    const refresh = async () => {
      const request = ++revision;
      try {
        const [nextStatus, nextMetadata, nextSettings] = await Promise.all([getLocalDirectoryStatus(worldId), getLocalSyncMetadata(worldId), getLocalSyncSettings(worldId)]);
        if (!active || request !== revision) return;
        setStatus(nextStatus); setMetadata(nextMetadata); setSettings(nextSettings);
      } catch {
        if (active && request === revision) setNotice({ tone: "error", message: t("localDirectory.inspectFailed") });
      }
    };
    /** 安全触发本地同步状态刷新。 */
    const refreshSafely = () => { void refresh(); };
    refreshSafely();
    window.addEventListener(LOCAL_SYNC_EVENT, refreshSafely);
    window.addEventListener("focus", refreshSafely);
    return () => { active = false; window.removeEventListener(LOCAL_SYNC_EVENT, refreshSafely); window.removeEventListener("focus", refreshSafely); };
  }, [t, worldId]);

  /** 展示待审查的本地变更详情并预填可安全导入项的默认决策。 */
  function review(next: LocalSyncInspection) {
    setInspection(next);
    setResolutions(Object.fromEntries(next.changes.filter((change) => change.kind === "local-only" && change.canImport).map((change) => [change.path, "local" as const])));
    setNotice(null);
  }
  /** 统一执行异步本地目录操作并处理取消、冲突审查与错误映射。 */
  async function run(action: () => Promise<void>) {
    setBusy(true); setNotice(null);
    try { await action(); }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (error instanceof LocalSyncReviewRequired) { review(error.inspection); return; }
      const code = error instanceof Error ? error.message : "";
      setNotice({ tone: "error", message: t(code === "directory-world-mismatch" ? "localDirectory.worldMismatch" : code === "workspace-changed" || code === "local-file-changed" ? "localDirectory.staleReview" : code === "workspace-updated-in-another-tab" ? "localDirectory.anotherTab" : code === "invalid-local-manifest" ? "localDirectory.invalidManifest" : "localDirectory.syncFailed") });
      setStatus(await getLocalDirectoryStatus(worldId).catch(() => ({ state: "disconnected" as const })));
    } finally { setBusy(false); }
  }
  /** 选择并绑定本地工作区目录。 */
  function chooseDirectory() {
    void run(async () => { setStatus(await chooseLocalWorkspaceDirectory()); setInspection(null); setNotice({ tone: "success", message: t("localDirectory.connected") }); });
  }
  /** 触发与本地目录的同步，并在指定时携带冲突解决选项。 */
  function syncDirectory(apply = false) {
    void run(async () => {
      const result = await syncWorkspaceToLocalDirectory(apply && inspection ? { fingerprint: inspection.fingerprint, resolutions } : {});
      setInspection(null);
      setNotice({ tone: "success", message: result.written === 0 ? t("localDirectory.noInboundChanges") : t("localDirectory.synced", { time: date(result.syncedAt) }) });
    });
  }
  /** 检查本地目录中的文件变更与潜在冲突。 */
  function checkChanges() {
    void run(async () => {
      const next = await inspectLocalWorkspaceDirectory();
      review(next);
      if (next.changes.every((change) => change.kind === "clean")) setNotice({ tone: "success", message: t("localDirectory.noInboundChanges") });
    });
  }
  /** 更新本地目录同步模式、防抖延迟或快照保留上限设置。 */
  function changeSetting(patch: Partial<LocalSyncSettings>) {
    void run(async () => { await updateLocalSyncSettings(patch, worldId); });
  }
  const inbound = inspection?.changes.filter((change) => change.kind === "local-only" || change.kind === "conflict") ?? [];
  const reviewed = inbound.every((change) => Boolean(resolutions[change.path]));
  const hasChanges = inspection?.changes.some((change) => change.kind !== "clean");
  const statusText = metadata.syncing ? t("localDirectory.syncing") : metadata.blocked ? t("localDirectory.changesDetected") : metadata.lastError ? t("localDirectory.syncFailed") : metadata.dirty ? settings.mode === "auto" ? t("localDirectory.pendingDelay", { seconds: settings.delaySeconds }) : t("localDirectory.pendingManual") : metadata.lastSyncedAt ? t("localDirectory.lastSynced", { time: date(metadata.lastSyncedAt) }) : t("localDirectory.notSynced");

  return <section className="ws-compact-surface ws-panel-padding">
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex items-start gap-4"><span className="ws-section-icon">{ready ? <FolderCheck size={18} /> : <Folder size={18} />}</span><div><p className="ws-eyebrow">{t("localDirectory.eyebrow")}</p><h2 className="ws-display mt-1 text-2xl font-semibold">{t("localDirectory.title")}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-muted)]">{t("localDirectory.description")}</p></div></div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <button type="button" disabled={working || status.state === "unsupported"} onClick={chooseDirectory} className="ws-button-secondary h-11 rounded-full px-5 text-sm font-semibold">{folderName ? t("localDirectory.change") : t("localDirectory.choose")}</button>
        {status.state === "permission-required" ? <button type="button" disabled={working} onClick={() => void run(reconnectLocalWorkspaceDirectory)} className="ws-button-primary h-11 rounded-full px-5 text-sm font-semibold">{t("localDirectory.reauthorize")}</button> : null}
        {ready ? <><button type="button" disabled={working} onClick={checkChanges} className="ws-button-secondary h-11 rounded-full px-5 text-sm font-semibold">{t("localDirectory.checkChanges")}</button><button type="button" disabled={working} onClick={() => syncDirectory()} className="ws-button-primary flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold"><RefreshCw size={15} className={working ? "animate-spin" : ""} />{t("localDirectory.syncNow")}</button></> : null}
      </div>
    </div>
    <div className="mt-5 flex items-start justify-between gap-4 rounded-xl bg-[var(--surface-muted)] px-4 py-3"><div><p className="text-xs font-semibold">{folderName ?? t(`localDirectory.status.${status.state}`)}</p><p className="mt-1 text-xs leading-5 text-[var(--text-faint)]">{folderName ? t("localDirectory.worldBinding") : t("localDirectory.noFolder")}</p>{folderName ? <p role="status" className={`mt-2 text-xs leading-5 ${metadata.lastError ? "text-red-500" : metadata.blocked ? "text-amber-600 dark:text-amber-300" : "text-[var(--text-faint)]"}`}>{statusText}</p> : null}</div>{folderName ? <button type="button" disabled={working} onClick={() => void run(async () => { await disconnectLocalWorkspaceDirectory(worldId); setInspection(null); setNotice({ tone: "success", message: t("localDirectory.disconnected") }); })} className="ws-button-secondary flex min-h-9 shrink-0 items-center gap-2 rounded-full px-3 text-xs"><Unplug size={14} />{t("localDirectory.disconnect")}</button> : null}</div>
    {folderName ? <fieldset disabled={working} className="mt-5 grid gap-4 border-y border-[var(--border)] py-4 sm:grid-cols-3">
      <legend className="sr-only">{t("localDirectory.syncSettings")}</legend>
      <label className="text-xs font-semibold text-[var(--text-muted)]">{t("localDirectory.mode")}<select value={settings.mode} onChange={(event) => changeSetting({ mode: event.target.value as LocalSyncSettings["mode"] })} className="ws-input mt-2 h-10 w-full rounded-xl px-3 text-sm"><option value="manual">{t("localDirectory.modeManual")}</option><option value="auto">{t("localDirectory.modeAuto")}</option></select></label>
      <label className="text-xs font-semibold text-[var(--text-muted)]">{t("localDirectory.delay")}<select value={settings.delaySeconds} onChange={(event) => changeSetting({ delaySeconds: Number(event.target.value) })} className="ws-input mt-2 h-10 w-full rounded-xl px-3 text-sm">{[5, 15, 30, 60, 120, 300, 600].map((seconds) => <option key={seconds} value={seconds}>{t("localDirectory.seconds", { seconds })}</option>)}</select></label>
      <label className="text-xs font-semibold text-[var(--text-muted)]">{t("localDirectory.snapshotLimit")}<select value={settings.snapshotLimit} onChange={(event) => changeSetting({ snapshotLimit: Number(event.target.value) })} className="ws-input mt-2 h-10 w-full rounded-xl px-3 text-sm">{[1, 5, 10, 20, 50, 100].map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
    </fieldset> : null}
    {inspection && hasChanges ? <div className="mt-5">
      <h3 className="text-sm font-semibold">{t("localDirectory.reviewTitle")}</h3><div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--text-muted)]"><span>{t("localDirectory.browserChanges", { count: inspection.summary["browser-only"] })}</span><span>{t("localDirectory.localChanges", { count: inspection.summary["local-only"] })}</span><span>{t("localDirectory.conflicts", { count: inspection.summary.conflict })}</span></div>
      <p className="mt-3 text-xs leading-6 text-[var(--text-faint)]">{t("localDirectory.reviewHelp")}</p>
      <div className="mt-3 max-h-96 overflow-y-auto divide-y divide-[var(--border)] border-y border-[var(--border)]">{inbound.map((change) => <div key={change.path} className="grid gap-3 py-4 sm:grid-cols-2">
        <div className="min-w-0"><p style={{ overflowWrap: "anywhere" }} className="text-xs font-semibold">{change.path}</p><p className="mt-1 text-xs leading-5 text-[var(--text-faint)]">{change.issue ? t(`localDirectory.issue.${change.issue}`) : t(change.kind === "conflict" ? "localDirectory.chooseVersion" : "localDirectory.localEdit")}</p></div>
        <label className="text-xs"><span className="sr-only">{t("localDirectory.resolveFile", { path: change.path })}</span><select disabled={working} value={resolutions[change.path] ?? ""} onChange={(event) => setResolutions((previous) => ({ ...previous, [change.path]: event.target.value as LocalSyncResolution }))} className="ws-input h-10 w-full rounded-xl px-3"><option value="" disabled>{t("localDirectory.selectResolution")}</option><option value="browser">{t("localDirectory.version.browser")}</option>{change.canImport ? <><option value="local">{t("localDirectory.version.local")}</option><option value="both">{t("localDirectory.version.both")}</option></> : null}</select></label>
        <details className="sm:col-span-2"><summary className="cursor-pointer text-xs text-[var(--accent)]">{t("localDirectory.compareContents")}</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{[[t("localDirectory.version.browser"), comparisonText(change.browserText)], [t("localDirectory.version.local"), comparisonText(change.localText)]].map(([label, text]) => <div key={label} className="min-w-0"><p className="mb-1 text-xs font-semibold">{label}</p><pre style={{ overflowWrap: "anywhere" }} className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--surface-muted)] p-3 text-xs leading-5">{text ?? t("localDirectory.fileAbsent")}</pre></div>)}</div></details>
      </div>)}</div>
      <div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={working || !reviewed} onClick={() => syncDirectory(true)} className="ws-button-primary min-h-11 rounded-full px-5 text-sm font-semibold">{inbound.length ? t("localDirectory.applyResolution") : t("localDirectory.syncNow")}</button><button type="button" disabled={working} onClick={checkChanges} className="ws-button-secondary min-h-11 rounded-full px-5 text-sm">{t("localDirectory.checkChanges")}</button></div>
    </div> : null}
    <div className="mt-4 flex items-start gap-2 text-xs leading-6 text-[var(--text-faint)]">{status.state === "unsupported" ? <ShieldAlert size={15} className="mt-1 shrink-0" /> : <CheckCircle2 size={15} className="mt-1 shrink-0 text-[var(--accent)]" />}<span>{status.state === "unsupported" ? t("localDirectory.unsupportedHelp") : t("localDirectory.structureV2")}</span></div>
    {notice ? <p role="status" className={`mt-3 text-xs leading-6 ${notice.tone === "success" ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>{notice.message}</p> : null}
  </section>;
}
