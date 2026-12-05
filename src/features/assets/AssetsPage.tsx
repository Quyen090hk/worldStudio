import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  File,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  HardDrive,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Square,
  Tag,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useSearchParams } from "react-router-dom";

import { MotionPage } from "../../shared/components/MotionPage";
import { SelectMenu } from "../../shared/components/SelectMenu";
import { ProgressiveWindowFooter } from "../../shared/components/ProgressiveWindowFooter";
import { useProgressiveWindow } from "../../shared/hooks/useProgressiveWindow";
import { useSoftDialog } from "../../shared/components/softDialogContext";
import { useI18n } from "../../shared/i18n";
import { popoverMotion, swissSpring } from "../../shared/motion/presets";
import { addAssetFile, deleteAssetFile } from "./actions/assetActions";
import {
  ASSET_KINDS,
  filterAssets,
  formatAssetSize,
} from "./assetModel";
import { loadAssetFile } from "./assetStorage";
import { useAssetStore } from "./stores/useAssetStore";
import type { AssetKind, AssetRecord } from "./types";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { isTopmostModal, lockBodyScroll, trapModalFocus } from "../../shared/components/modalFocus";
import { useManuscriptStore } from "../manuscript/stores/useManuscriptStore";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { getAssetRemovalImpact, getEmbeddedAssetIds, getEntryAssetIds } from "./assetReferences";

const KIND_ICONS: Record<AssetKind, LucideIcon> = {
  image: FileImage,
  audio: FileAudio,
  video: FileVideo,
  document: FileText,
  other: File,
};

type Notice = { tone: "success" | "error"; message: string };

/** 资源卡片缩略预览组件，图片资源加载原图展示，其余类型显示图标占位。 */
function AssetPreview({ asset }: { asset: AssetRecord }) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const Icon = KIND_ICONS[asset.kind];

  useEffect(() => {
    if (asset.kind !== "image") return;
    let active = true;
    let url: string | null = null;

    loadAssetFile(asset.id)
      .then((file) => {
        if (!file || !active) return;
        url = URL.createObjectURL(file);
        setObjectUrl(url);
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset.id, asset.kind]);

  if (objectUrl) {
    return (
      <img
        src={objectUrl}
        alt=""
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-full items-center justify-center bg-[var(--surface-muted)] text-[var(--text-faint)]">
      <Icon size={36} strokeWidth={1.35} aria-hidden="true" />
    </div>
  );
}

/** 资源元数据编辑弹窗组件，支持修改资源名称与标签并校验未保存变更。 */
function AssetEditor({
  asset,
  onClose,
}: {
  asset: AssetRecord;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const dialog = useSoftDialog();
  const updateAsset = useAssetStore((state) => state.updateAsset);
  const initialTags = asset.tags.join(", ");
  const [name, setName] = useState(asset.name);
  const [tags, setTags] = useState(initialTags);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const isDirty = name !== asset.name || tags !== initialTags;

  /** 检查是否存在未保存修改并在关闭编辑弹窗前弹出二次确认。 */
  async function requestClose() {
    if (!isDirty) {
      onClose();
      return;
    }
    const confirmed = await dialog.confirm({
      message: t("assets.unsavedConfirm"),
      confirmLabel: t("common.confirm"),
    });
    if (confirmed) onClose();
  }

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const unlockScroll = lockBodyScroll();
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());

    /** 监听 Escape 键以在顶层模态状态关闭编辑弹窗。 */
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && isTopmostModal(dialogRef.current)) {
        event.preventDefault();
        if (!isDirty) {
          onClose();
          return;
        }
        void dialog.confirm({
          message: t("assets.unsavedConfirm"),
          confirmLabel: t("common.confirm"),
        }).then((confirmed) => {
          if (confirmed) onClose();
        });
      }
    }

    window.addEventListener("keydown", handleEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleEscape);
      unlockScroll();
      window.requestAnimationFrame(() => previousFocusRef.current?.focus({ preventScroll: true }));
    };
  }, [dialog, isDirty, onClose, t]);

  /** 校验资源名称并提交名称及标签变更后关闭编辑弹窗。 */
  function save() {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    updateAsset(asset.id, {
      name: trimmedName,
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    });
    onClose();
  }

  /** 在编辑弹窗内部循环限制 Tab 键焦点切换范围。 */
  function trapFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="ws-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) void requestClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="asset-editor-title"
        onKeyDown={trapFocus}
        className="ws-dialog-surface ws-popover-enter ws-panel-padding w-full max-w-lg"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="asset-editor-title"
              className="text-xl font-semibold text-[var(--text)]"
            >
              {t("assets.edit")}
            </h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">{t("assets.metadata")}</p>
          </div>
          <button
            type="button"
            onClick={() => void requestClose()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
            aria-label={t("common.close")}
          >
            <X size={17} />
          </button>
        </div>

        <label className="mt-6 block">
          <span className="ws-field-label">
            {t("assets.name")}
          </span>
          <input
            ref={inputRef}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="ws-input mt-2 w-full px-4 py-3 text-sm"
          />
        </label>

        <label className="mt-4 block">
          <span className="ws-field-label">
            {t("common.tags")}
          </span>
          <input
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder={t("assets.tagsPlaceholder")}
            className="ws-input mt-2 w-full px-4 py-3 text-sm"
          />
        </label>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => void requestClose()}
            className="ws-button-secondary rounded-lg px-5 py-2.5 text-sm font-semibold"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!name.trim()}
            className="ws-button-primary rounded-lg px-5 py-2.5 text-sm font-semibold"
          >
            {t("common.saveChanges")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 资源灯箱预览弹窗组件，支持图片缩放、音视频播放、文本预览及前后切换。 */
function AssetLightbox({
  asset,
  referenceCount,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onClose,
  onEdit,
  onDownload,
  onDelete,
}: {
  asset: AssetRecord;
  referenceCount: number;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onEdit: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const Icon = KIND_ICONS[asset.kind];
  const isTextLike =
    asset.mediaType.startsWith("text/") ||
    asset.mediaType === "application/json" ||
    /\.(txt|md|markdown|json|csv|yml|yaml)$/i.test(asset.name);

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const unlockScroll = lockBodyScroll();
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    /** 处理灯箱弹窗的 Escape 关闭、左右方向键切换及焦点限制。 */
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && isTopmostModal(dialogRef.current)) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "ArrowLeft" && hasPrev && onPrev) {
        event.preventDefault();
        onPrev();
        return;
      }
      if (event.key === "ArrowRight" && hasNext && onNext) {
        event.preventDefault();
        onNext();
        return;
      }
      trapModalFocus(event, dialogRef.current);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      unlockScroll();
      window.requestAnimationFrame(() => previousFocusRef.current?.focus({ preventScroll: true }));
    };
  }, [hasNext, hasPrev, onClose, onNext, onPrev]);

  useEffect(() => {
    let active = true;
    let url: string | null = null;
    loadAssetFile(asset.id)
      .then(async (file) => {
        if (!file || !active) return;
        if (asset.kind === "image" || asset.kind === "audio" || asset.kind === "video") {
          url = URL.createObjectURL(file);
          setObjectUrl(url);
        } else if (isTextLike) {
          const text = await file.slice(0, 65536).text();
          if (active) setTextPreview(text);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset.id, asset.kind, isTextLike]);

  return (
    <div
      className="ws-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="asset-lightbox-title"
        className="ws-dialog-surface ws-popover-enter flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="asset-lightbox-title" className="truncate text-base font-semibold text-[var(--text)]">
              {asset.name}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-faint)]">
              {t(`assets.kind.${asset.kind}`)} · {formatAssetSize(asset.size)} · {t("assets.referencesCount", { count: referenceCount })}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {hasPrev && onPrev ? (
              <button
                type="button"
                onClick={onPrev}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                aria-label={t("common.previous")}
              >
                <ChevronLeft size={18} />
              </button>
            ) : null}
            {hasNext && onNext ? (
              <button
                type="button"
                onClick={onNext}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                aria-label={t("common.next")}
              >
                <ChevronRight size={18} />
              </button>
            ) : null}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              aria-label={t("common.close")}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="flex min-h-[16rem] flex-1 items-center justify-center overflow-auto bg-[var(--bg-subtle)] p-4">
          {asset.kind === "image" && objectUrl ? (
            <button
              type="button"
              onClick={() => setZoomed((value) => !value)}
              aria-label={t("assets.zoomToggle")}
              title={t("assets.zoomToggle")}
              className="rounded-lg"
              style={{ cursor: zoomed ? "zoom-out" : "zoom-in" }}
            >
              <img
                src={objectUrl}
                alt={asset.name}
                className="max-h-[62vh] max-w-full rounded-lg object-contain shadow-lg transition-transform"
                style={zoomed ? { transform: "scale(1.25)" } : undefined}
              />
            </button>
          ) : asset.kind === "audio" && objectUrl ? (
            <audio controls src={objectUrl} className="w-full max-w-md" />
          ) : asset.kind === "video" && objectUrl ? (
            <video controls src={objectUrl} className="max-h-[62vh] max-w-full rounded-lg" />
          ) : textPreview !== null ? (
            <pre className="max-h-[60vh] w-full overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] p-4 font-mono text-xs leading-6 text-[var(--text)] whitespace-pre-wrap">
              {textPreview}
            </pre>
          ) : (
            <div className="text-center text-[var(--text-faint)]">
              <Icon size={40} strokeWidth={1.35} className="mx-auto mb-3" />
              <p className="text-xs">{t("assets.textPreviewUnavailable")}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] px-5 py-3">
          <div className="flex flex-wrap gap-1.5">
            {asset.tags.map((tag) => (
              <span key={tag} className="rounded-md bg-[var(--surface-muted)] px-2 py-1 text-xs text-[var(--text-muted)]">
                #{tag}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onEdit} className="ws-button-secondary flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold">
              <Pencil size={13} />
              {t("common.edit")}
            </button>
            <button type="button" onClick={onDownload} className="ws-button-secondary flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold">
              <Download size={13} />
              {t("assets.downloadNamed", { name: "" }).trim()}
            </button>
            <button type="button" onClick={onDelete} className="ws-danger-button flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold">
              <Trash2 size={13} />
              {t("common.delete")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 资源库主页面组件，提供资源导入、筛选排序、批量操作、预览与编辑管理。 */
export function AssetsPage() {
  const dialog = useSoftDialog();
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedAssetId = searchParams.get("asset");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importControllerRef = useRef<AbortController | null>(null);
  const assets = useAssetStore((state) => state.assets);
  const updateAsset = useAssetStore((state) => state.updateAsset);
  const entries = useEntryStore((state) => state.entries);
  const activeWorldId = useWorldRegistryStore((state) => state.activeWorldId);
  const nodes = useManuscriptStore((state) => state.nodes);
  const reduceMotion = useReducedMotion();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<AssetKind | "all">("all");
  const [usageFilter, setUsageFilter] = useState<"all" | "used" | "unused">("all");
  const [sortBy, setSortBy] = useState<"newest" | "name" | "size">("newest");
  const [batchState, setBatchState] = useState<{ worldId: string; active: boolean; ids: string[] }>({
    worldId: activeWorldId,
    active: false,
    ids: [],
  });
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const assetIdSet = useMemo(() => new Set(assets.map((asset) => asset.id)), [assets]);
  const selectMode = batchState.worldId === activeWorldId && batchState.active;
  const selectedIds = useMemo(
    () => (batchState.worldId === activeWorldId ? batchState.ids.filter((id) => assetIdSet.has(id)) : []),
    [activeWorldId, assetIdSet, batchState.ids, batchState.worldId],
  );
  const focusedAssetId = assets.some((asset) => asset.id === requestedAssetId) ? requestedAssetId : null;
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  useEffect(() => () => importControllerRef.current?.abort(), [activeWorldId]);

  useEffect(() => {
    if (!focusedAssetId) return;
    const frame = window.requestAnimationFrame(() => {
      const card = document.getElementById(`asset-${focusedAssetId}`);
      card?.scrollIntoView({ block: "center" });
      card?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusedAssetId]);

  /** 清除 URL 查询参数中的聚焦资源标识。 */
  function clearAssetFocus() {
    if (!requestedAssetId) return;
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("asset");
      return next;
    }, { replace: true });
  }

  const referencedAssetIds = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of entries) for (const id of getEntryAssetIds(entry)) ids.add(id);
    for (const node of nodes) for (const id of getEmbeddedAssetIds(node.content)) ids.add(id);
    return ids;
  }, [entries, nodes]);
  const visibleAssets = useMemo(() => {
    const base = filterAssets(assets, focusedAssetId ? "" : query, focusedAssetId ? "all" : kind);
    const byUsage = focusedAssetId || usageFilter === "all"
      ? base
      : base.filter((asset) =>
          usageFilter === "used"
            ? referencedAssetIds.has(asset.id)
            : !referencedAssetIds.has(asset.id),
        );
    return [...byUsage].sort((left, right) => {
      if (sortBy === "name") return left.name.localeCompare(right.name);
      if (sortBy === "size") return right.size - left.size;
      return Date.parse(right.createdAt) - Date.parse(left.createdAt);
    });
  }, [assets, focusedAssetId, kind, query, referencedAssetIds, sortBy, usageFilter]);
  const focusedAssetIndex = focusedAssetId ? visibleAssets.findIndex((asset) => asset.id === focusedAssetId) : -1;
  const assetWindow = useProgressiveWindow(visibleAssets, {
    initialCount: 48,
    step: 48,
    resetKey: `${activeWorldId}:${kind}:${usageFilter}:${sortBy}:${query}`,
    ensureIndex: focusedAssetIndex,
  });
  const totalSize = assets.reduce((sum, asset) => sum + asset.size, 0);
  // Manuscripts are shared across the writing project; worldId is provenance.
  // Report the same full chapter scope that asset deletion actually updates.
  const kindCounts = useMemo(() => Object.fromEntries(ASSET_KINDS.map((assetKind) => [assetKind, assets.filter((asset) => asset.kind === assetKind).length])), [assets]);
  const unusedCount = assets.filter((asset) => !referencedAssetIds.has(asset.id)).length;
  const editingAsset = assets.find((asset) => asset.id === editingId) ?? null;
  const previewIndex = previewId ? visibleAssets.findIndex((asset) => asset.id === previewId) : -1;
  const previewAsset = previewIndex >= 0 ? visibleAssets[previewIndex] : (assets.find((asset) => asset.id === previewId) ?? null);

  /** 在批量选择模式下切换指定资源的选中状态。 */
  function toggleSelect(assetId: string) {
    setBatchState((current) => {
      const baseIds = current.worldId === activeWorldId ? current.ids : [];
      const nextIds = baseIds.includes(assetId)
        ? baseIds.filter((item) => item !== assetId)
        : [...baseIds, assetId];
      return { worldId: activeWorldId, active: true, ids: nextIds };
    });
  }

  /** 弹窗输入标签并为所有已选中资源批量追加该标签。 */
  async function handleBulkTag() {
    if (selectedIds.length === 0) return;
    const raw = await dialog.prompt({
      title: t("entries.bulkTag"),
      message: t("assets.tagsPlaceholder"),
      placeholder: t("common.tags"),
    });
    const tag = raw?.trim();
    if (!tag) return;
    for (const asset of assets) {
      if (!selectedSet.has(asset.id) || asset.tags.includes(tag)) continue;
      updateAsset(asset.id, { name: asset.name, tags: [...asset.tags, tag] });
    }
  }

  /** 统计引用影响并经确认后批量删除所有已选中资源。 */
  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    const targetIds = [...selectedIds];
    const impacts = targetIds.map((id) => getAssetRemovalImpact(id, entries, nodes));
    const totalRefs = impacts.reduce((sum, impact) => sum + impact.entries + impact.manuscripts + impact.cards, 0);
    const totalCards = impacts.reduce((sum, impact) => sum + impact.cards, 0);
    const baseMessage = t("assets.bulkDeleteConfirm", { count: targetIds.length });
    const message = [
      baseMessage,
      totalRefs > 0 ? t("assets.referencesCount", { count: totalRefs }) : "",
      totalCards > 0 ? t("assets.deleteCardWarning", { cards: totalCards }) : "",
    ].filter(Boolean).join(" ");
    const deleteWorldId = useWorldRegistryStore.getState().activeWorldId;
    const confirmed = await dialog.confirm({
      message,
      danger: true,
      confirmLabel: t("common.delete"),
    });
    if (!confirmed || useWorldRegistryStore.getState().activeWorldId !== deleteWorldId) return;
    setNotice(null);
    let failed = 0;
    let deleted = 0;
    for (const id of targetIds) {
      if (useWorldRegistryStore.getState().activeWorldId !== deleteWorldId) break;
      try {
        await deleteAssetFile(id);
        deleted += 1;
        if (previewId === id) setPreviewId(null);
        if (editingId === id) setEditingId(null);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) failed += 1;
      }
    }
    if (useWorldRegistryStore.getState().activeWorldId === deleteWorldId) {
      if (failed > 0) setNotice({ tone: "error", message: t("assets.deleteFailed") });
      else if (deleted > 0) setNotice({ tone: "success", message: t("assets.deleteSuccess") });
    }
    setBatchState({ worldId: activeWorldId, active: false, ids: [] });
  }
  const previewImpact = useMemo(
    () => (previewAsset ? getAssetRemovalImpact(previewAsset.id, entries, nodes) : null),
    [entries, nodes, previewAsset],
  );

  /** 批量导入文件列表中的资源并反馈导入成功、重复或失败提示。 */
  async function uploadFileList(files: File[]) {
    if (!files.length || busy) return;

    const importWorldId = useWorldRegistryStore.getState().activeWorldId;
    const controller = new AbortController();
    importControllerRef.current = controller;
    setBusy(true);
    setNotice(null);
    let imported = 0;
    let rejected = 0;
    let duplicateName = "";
    for (const file of files) {
      if (controller.signal.aborted || useWorldRegistryStore.getState().activeWorldId !== importWorldId) break;
      try {
        await addAssetFile(file, controller.signal);
        imported += 1;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") { controller.abort(); break; }
        if (error instanceof Error && error.message.startsWith("asset-duplicate:")) {
          duplicateName = error.message.slice("asset-duplicate:".length);
        }
        rejected += 1;
      }
    }
    setBusy(false);
    importControllerRef.current = null;
    if (controller.signal.aborted || useWorldRegistryStore.getState().activeWorldId !== importWorldId) return;

    if (imported) {
      setNotice({
        tone: rejected ? "error" : "success",
        message: rejected
          ? t("assets.partialImport", { imported, rejected })
          : t("assets.importSuccess", { count: imported }),
      });
    } else {
      setNotice({ tone: "error", message: duplicateName ? t("assets.duplicate", { name: duplicateName }) : t("assets.importFailed") });
    }
  }

  /** 处理文件选择器变更事件并触发选中文件上传。 */
  async function importFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    await uploadFileList(files);
  }

  /** 在文件拖入页面区域时阻止默认行为并显示拖拽上传提示。 */
  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragOver(true);
  }

  /** 在拖拽指针离开页面容器时隐藏拖拽上传提示。 */
  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragOver(false);
  }

  /** 处理文件拖放事件并触发拖入文件列表的上传导入。 */
  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    setDragOver(false);
    void uploadFileList([...event.dataTransfer.files]);
  }

  /** 读取指定资源二进制文件并通过临时链接触发浏览器下载。 */
  async function downloadAsset(asset: AssetRecord) {
    setNotice(null);
    try {
      const file = await loadAssetFile(asset.id);
      if (!file) throw new Error("missing-file");
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = asset.name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setNotice({ tone: "error", message: t("assets.fileMissing") });
    }
  }

  /** 展示资源引用影响确认弹窗并在确认后执行单个资源删除。 */
  async function removeAsset(asset: AssetRecord) {
    const deleteWorldId = useWorldRegistryStore.getState().activeWorldId;
    const impact = getAssetRemovalImpact(asset.id, entries, nodes);
    const referenceMessage = impact.entries || impact.manuscripts
      ? t("assets.deleteReferencedConfirm", { name: asset.name, ...impact })
      : t("assets.deleteConfirm", { name: asset.name });
    const message = impact.cards > 0 ? `${referenceMessage}\n\n${t("assets.deleteCardWarning", { cards: impact.cards })}` : referenceMessage;
    if (!await dialog.confirm({ message, danger: true, confirmLabel: t("common.delete") })) return;
    if (useWorldRegistryStore.getState().activeWorldId !== deleteWorldId) return;
    setDeletingId(asset.id);
    setNotice(null);
    try {
      await deleteAssetFile(asset.id);
      if (useWorldRegistryStore.getState().activeWorldId === deleteWorldId) setNotice({ tone: "success", message: t("assets.deleteSuccess") });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError") && useWorldRegistryStore.getState().activeWorldId === deleteWorldId) setNotice({ tone: "error", message: t("assets.deleteFailed") });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <MotionPage className="relative space-y-5">
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="space-y-5"
      >
      {dragOver ? (
        <div className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-[var(--radius-overlay)] border-2 border-dashed border-[var(--accent)] bg-[color-mix(in_srgb,var(--surface-solid)_88%,transparent)] backdrop-blur-sm">
          <div className="text-center">
            <Upload size={32} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 text-sm font-semibold text-[var(--text)]">{t("assets.dropHint")}</p>
          </div>
        </div>
      ) : null}
      <header className="flex flex-wrap items-start justify-between gap-4 pb-1">
        <div className="min-w-0">
          <h1 className="ws-page-heading">{t("nav.assets")}</h1>
          <p className="ws-page-description">{t("assets.description")}</p>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          disabled={busy}
          onChange={importFiles}
          className="hidden"
        />
        {assets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBatchState((current) => {
                  const currentlyActive = current.worldId === activeWorldId && current.active;
                  return { worldId: activeWorldId, active: !currentlyActive, ids: [] };
                });
              }}
              aria-pressed={selectMode}
              className={`ws-button-secondary flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${selectMode ? "ws-chip-active" : ""}`}
            >
              <CheckSquare size={15} aria-hidden="true" />
              {t("assets.selectMode")}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="ws-button-primary flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold"
            >
              {busy ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              {busy ? t("assets.importing") : t("assets.add")}
            </button>
          </div>
        ) : null}
      </header>
      <div className="ws-editorial-rule" />

      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-[var(--radius-surface)] border border-[var(--border)] bg-[var(--surface-solid)] p-4 sm:grid-cols-4 sm:gap-0 sm:py-5">
        {[
          [t("assets.totalFiles"), assets.length],
          [t("assets.images"), kindCounts.image],
          [t("assets.storageUsed"), formatAssetSize(totalSize)],
        ].map(([label, value], index) => (
          <div key={label} className={`min-w-0 sm:px-5 ${index ? "sm:border-l sm:border-[var(--border)]" : ""}`}>
            <dt className="text-xs font-medium text-[var(--text-muted)]">
              {label}
            </dt>
            <dd className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums text-[var(--text)]">
              {value}
            </dd>
          </div>
        ))}
        <div className="min-w-0 sm:border-l sm:border-[var(--border)] sm:px-5">
          <button
            type="button"
            onClick={() => {
              clearAssetFocus();
              setUsageFilter((current) => (current === "unused" ? "all" : "unused"));
            }}
            aria-pressed={usageFilter === "unused"}
            className="w-full rounded-lg text-left transition hover:text-[var(--accent)]"
          >
            <dt className={`text-xs font-medium ${usageFilter === "unused" ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}`}>
              {t("assets.unused")}
            </dt>
            <dd className={`mt-1.5 text-xl font-semibold tracking-tight tabular-nums ${usageFilter === "unused" ? "text-[var(--accent)]" : "text-[var(--text)]"}`}>
              {unusedCount}
            </dd>
          </button>
        </div>
      </dl>

      <section className="ws-compact-surface ws-panel-padding-compact">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <label className="ws-input ws-field flex min-w-0 flex-1 items-center gap-3 sm:max-w-xs">
              <Search size={16} className="text-[var(--text-faint)]" />
              <input
                type="search"
                value={query}
                onChange={(event) => { clearAssetFocus(); setQuery(event.target.value); }}
                placeholder={t("assets.search")}
                aria-label={t("assets.search")}
                className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none placeholder:text-[var(--text-faint)]"
              />
            </label>
            <SelectMenu
              value={usageFilter}
              onChange={(value) => { clearAssetFocus(); setUsageFilter(value as "all" | "used" | "unused"); }}
              ariaLabel={t("assets.usageAll")}
              className="h-10 w-36"
              buttonClassName="px-3 text-xs"
              options={[
                { value: "all", label: t("assets.usageAll") },
                { value: "used", label: t("assets.usageUsed") },
                { value: "unused", label: t("assets.usageUnused") },
              ]}
            />
            <SelectMenu
              value={sortBy}
              onChange={(value) => setSortBy(value as "newest" | "name" | "size")}
              ariaLabel={t("assets.sortNewest")}
              className="h-10 w-36"
              buttonClassName="px-3 text-xs"
              options={[
                { value: "newest", label: t("assets.sortNewest") },
                { value: "name", label: t("assets.sortName") },
                { value: "size", label: t("assets.sortSize") },
              ]}
            />
          </div>
          <LayoutGroup id="assets-kind-tabs">
            <div className="flex min-w-0 gap-1 overflow-x-auto pb-1 xl:pb-0">
              {(["all", ...ASSET_KINDS] as const).map((filterKind) => {
                const active = (focusedAssetId ? "all" : kind) === filterKind;
                return (
                  <button
                    key={filterKind}
                    type="button"
                    onClick={() => { clearAssetFocus(); setKind(filterKind); }}
                    aria-pressed={active}
                    className={`relative inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? "border-transparent text-[var(--accent-strong)]"
                        : "border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="assets-kind-pill"
                        transition={reduceMotion ? { duration: 0 } : swissSpring}
                        className="absolute inset-0 rounded-lg border border-[var(--border-strong)] bg-[var(--accent-soft)]"
                      />
                    ) : null}
                    <span className="relative z-10">{t(`assets.kind.${filterKind}`)}</span>
                    <span aria-hidden="true" className="relative z-10 text-[.65rem] tabular-nums opacity-70">{filterKind === "all" ? assets.length : kindCounts[filterKind]}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>
        {query || kind !== "all" || usageFilter !== "all" || focusedAssetId ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
            <span role="status" className="text-xs tabular-nums text-[var(--text-muted)]">{t("assets.headerStatus", { count: visibleAssets.length, size: formatAssetSize(visibleAssets.reduce((sum, asset) => sum + asset.size, 0)) })}</span>
            <button type="button" onClick={() => { clearAssetFocus(); setQuery(""); setKind("all"); setUsageFilter("all"); }} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]">
              <X size={13} aria-hidden="true" />{t("common.clearFilters")}
            </button>
          </div>
        ) : null}
      </section>

      {notice ? (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            notice.tone === "success"
              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300"
          }`}
        >
          {notice.message}
        </div>
      ) : null}

      {visibleAssets.length ? (
        <>
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {assetWindow.visibleItems.map((asset) => {
            const KindIcon = KIND_ICONS[asset.kind];
            const isReferenced = referencedAssetIds.has(asset.id);
            const isSelected = selectedSet.has(asset.id);
            return (
              <article
                key={asset.id}
                id={`asset-${asset.id}`}
                tabIndex={-1}
                className={`group ws-compact-surface flex min-w-0 flex-col overflow-hidden transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--border-strong)] ${isSelected ? "ws-chip-active ring-2 ring-[var(--accent)]" : asset.id === focusedAssetId ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)]" : ""}`}
              >
                <button
                  type="button"
                  onClick={() => (selectMode ? toggleSelect(asset.id) : setPreviewId(asset.id))}
                  aria-label={selectMode ? asset.name : `${t("assets.preview")} ${asset.name}`}
                  className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border)] bg-[var(--surface-muted)] text-left"
                >
                  <AssetPreview asset={asset} />
                  {selectMode ? (
                    <span className="absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--accent)] shadow-sm">
                      {isSelected ? <CheckSquare size={15} /> : <Square size={15} />}
                    </span>
                  ) : null}
                </button>
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[.8rem] bg-[var(--accent-soft)] text-[var(--accent)]">
                      <KindIcon size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 title={asset.name} className="truncate text-sm font-semibold text-[var(--text)]">
                        {asset.name}
                      </h3>
                      <p className="mt-1 flex items-center gap-2 truncate text-xs text-[var(--text-muted)]">
                        <span>{t(`assets.kind.${asset.kind}`)}</span>
                        {isReferenced ? <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" /> : null}
                      </p>
                    </div>
                  </div>

                  {asset.tags.length ? (
                    <div className="mt-3 flex min-w-0 flex-wrap gap-1.5">
                      {asset.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="max-w-full truncate rounded-md bg-[var(--surface-muted)] px-2 py-1 text-[0.65rem] text-[var(--text-muted)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex-1" />
                  <div className="mt-4 flex items-center justify-end gap-1 border-t border-[var(--border)] pt-3">
                    <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 text-xs tabular-nums text-[var(--text-faint)]"><HardDrive size={12} aria-hidden="true" />{formatAssetSize(asset.size)}</span>
                    <button
                      type="button"
                      onClick={() => setEditingId(asset.id)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                      aria-label={t("assets.editNamed", { name: asset.name })}
                      title={t("assets.editNamed", { name: asset.name })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadAsset(asset)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                      aria-label={t("assets.downloadNamed", { name: asset.name })}
                      title={t("assets.downloadNamed", { name: asset.name })}
                    >
                      <Download size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAsset(asset)}
                      disabled={deletingId === asset.id}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-faint)] transition-colors hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-300"
                      aria-label={t("assets.deleteNamed", { name: asset.name })}
                      title={t("assets.deleteNamed", { name: asset.name })}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
        <ProgressiveWindowFooter
          hasMore={assetWindow.hasMore}
          remainingCount={assetWindow.remainingCount}
          onShowMore={assetWindow.showMore}
          onShowAll={assetWindow.showAll}
          sentinelRef={assetWindow.sentinelRef}
        />
        </>
      ) : (
        <section className="ws-compact-surface">
        <div className="ws-empty-state">
          {assets.length ? <Search size={28} strokeWidth={1.4} className="mx-auto mb-4 text-[var(--text-faint)]" aria-hidden="true" /> : <Upload size={28} strokeWidth={1.4} className="mx-auto mb-4 text-[var(--accent)]" aria-hidden="true" />}
          <h3 className="text-base font-semibold text-[var(--text)]">
            {assets.length ? t("assets.noMatches") : t("assets.empty")}
          </h3>
          <p className="mt-2 text-sm leading-6">{assets.length ? t("assets.noMatchesHelp") : t("assets.emptyHelp")}</p>
          {!assets.length ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="ws-button-primary mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg px-5 text-sm font-semibold"
            >
              {busy ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />}
              {busy ? t("assets.importing") : t("assets.chooseFiles")}
            </button>
          ) : null}
        </div>
        </section>
      )}

      {previewAsset ? (
        <AssetLightbox
          key={previewAsset.id}
          asset={previewAsset}
          referenceCount={previewImpact ? previewImpact.entries + previewImpact.manuscripts + previewImpact.cards : 0}
          hasPrev={previewIndex > 0}
          hasNext={previewIndex >= 0 && previewIndex < visibleAssets.length - 1}
          onPrev={() => {
            if (previewIndex > 0) setPreviewId(visibleAssets[previewIndex - 1].id);
          }}
          onNext={() => {
            if (previewIndex >= 0 && previewIndex < visibleAssets.length - 1) setPreviewId(visibleAssets[previewIndex + 1].id);
          }}
          onClose={() => setPreviewId(null)}
          onEdit={() => {
            setPreviewId(null);
            setEditingId(previewAsset.id);
          }}
          onDownload={() => void downloadAsset(previewAsset)}
          onDelete={() => {
            setPreviewId(null);
            void removeAsset(previewAsset);
          }}
        />
      ) : null}

      <AnimatePresence>
        {selectMode && selectedIds.length > 0 ? (
          <motion.div
            initial={reduceMotion ? false : popoverMotion.initial}
            animate={popoverMotion.animate}
            exit={reduceMotion ? undefined : popoverMotion.exit}
            transition={reduceMotion ? { duration: 0 } : popoverMotion.transition}
            className="ws-floating-dock fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface-solid)] px-4 py-2 shadow-xl"
          >
            <span className="px-2 text-xs font-semibold tabular-nums text-[var(--text)]">
              {t("entries.selectedCount", { count: selectedIds.length })}
            </span>
            <button
              type="button"
              onClick={() => void handleBulkTag()}
              className="ws-button-secondary inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
            >
              <Tag size={13} />
              {t("entries.bulkTag")}
            </button>
            <button
              type="button"
              onClick={() => void handleBulkDelete()}
              className="ws-danger-button inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
            >
              <Trash2 size={13} />
              {t("common.delete")}
            </button>
            <button
              type="button"
              onClick={() => setBatchState({ worldId: activeWorldId, active: false, ids: [] })}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              aria-label={t("common.close")}
            >
              <X size={14} />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {editingAsset ? (
        <AssetEditor
          key={editingAsset.id}
          asset={editingAsset}
          onClose={() => setEditingId(null)}
        />
      ) : null}
      </div>
    </MotionPage>
  );
}
