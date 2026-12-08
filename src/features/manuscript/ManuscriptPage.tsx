import { ArrowDown, ArrowUp, BookOpenText, ChevronRight, Download, FileText, FolderOpen, Globe, GripVertical, LayoutGrid, Maximize2, Minimize2, PenLine, Pencil, Plus, RotateCcw, ScrollText, Search, Settings2, Sparkles, Trash2 } from "lucide-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { MotionPage } from "../../shared/components/MotionPage";
import { useSoftDialog } from "../../shared/components/softDialogContext";
import { useI18n } from "../../shared/i18n";
import { listContainer, listItem, swissSpring } from "../../shared/motion/presets";
import { useEntryStore } from "../entries/stores/useEntryStore";
import { ManuscriptPassageEditor } from "./components/ManuscriptPassageEditor";
import type { ManuscriptTextSelection } from "./manuscriptTextSelection";
import type { CreativeScope } from "./creativeRun";
import { passageLabels } from "./passageLabels";
import { useTimelineStore } from "../timeline/stores/useTimelineStore";
import { useWorldRegistryStore } from "../world/stores/useWorldRegistryStore";
import { useWorldStore } from "../world/stores/useWorldStore";
import { createWorld, switchManuscript, switchWorld } from "../world/worldWorkspace";
import { getActiveManuscript, getManuscriptWorldIds, resolveNodeWorldId } from "./manuscriptWorlds";
import { ManuscriptInspector } from "./components/ManuscriptInspector";
import { ManuscriptWritingPopover } from "./components/ManuscriptWritingPopover";
import { CreativeFlowPanel } from "./components/CreativeFlowPanel";
import { ManuscriptEpigraph } from "./components/ManuscriptEpigraph";
import { SelectMenu } from "../../shared/components/SelectMenu";
import { ProgressiveWindowFooter } from "../../shared/components/ProgressiveWindowFooter";
import { useProgressiveWindow } from "../../shared/hooks/useProgressiveWindow";
import { downloadManuscriptMarkdown } from "./manuscriptExport";
import { countManuscriptWords } from "./manuscriptWordCount";
import { useManuscriptStore } from "./stores/useManuscriptStore";
import type { ManuscriptNode, ManuscriptNodeKind, ManuscriptStatus } from "./types";

const STATUS_DOT_COLORS: Record<ManuscriptStatus | ManuscriptNode["status"], string> = {
  idea: "#94a3b8",
  outline: "#8b5cf6",
  draft: "#3b5b8c",
  revised: "#a06d3b",
  final: "#10b981",
  planning: "#94a3b8",
  drafting: "#3b5b8c",
  revising: "#a06d3b",
  complete: "#10b981",
};

/** 根据手稿节点类型渲染对应的大纲图标。 */
function NodeIcon({ kind }: { kind: ManuscriptNodeKind }) {
  if (kind === "volume") return <FolderOpen size={15} />;
  if (kind === "chapter") return <FileText size={15} />;
  return <ScrollText size={14} />;
}

/** 渲染手稿工作区主页面，包含大纲树、白板视图、富文本正文编辑与 AI 写作助手。 */
export function ManuscriptPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const reduceMotion = useReducedMotion();
  const { locale, t } = useI18n();
  const passageText = passageLabels[locale];
  const dialog = useSoftDialog();
  const worldId = useWorldRegistryStore((state) => state.activeWorldId);
  const worlds = useWorldRegistryStore((state) => state.worlds);
  const world = useWorldStore((state) => state.profile);
  const manuscripts = useManuscriptStore((state) => state.manuscripts);
  const nodes = useManuscriptStore((state) => state.nodes);
  const activeManuscriptId = useManuscriptStore((state) => state.activeManuscriptId);
  const activeManuscriptByWorld = useManuscriptStore((state) => state.activeManuscriptByWorld);
  const activeNodeByManuscript = useManuscriptStore((state) => state.activeNodeByManuscript);
  const createManuscript = useManuscriptStore((state) => state.createManuscript);
  const updateManuscript = useManuscriptStore((state) => state.updateManuscript);
  const deleteManuscript = useManuscriptStore((state) => state.deleteManuscript);
  const createNode = useManuscriptStore((state) => state.createNode);
  const setCurrentManuscript = useManuscriptStore((state) => state.setCurrentManuscript);
  const setActiveNode = useManuscriptStore((state) => state.setActiveNode);
  const linkWorldToManuscript = useManuscriptStore((state) => state.linkWorldToManuscript);
  const updateNode = useManuscriptStore((state) => state.updateNode);
  const moveNode = useManuscriptStore((state) => state.moveNode);
  const reorderNode = useManuscriptStore((state) => state.reorderNode);
  const deleteNode = useManuscriptStore((state) => state.deleteNode);
  const restoreNodes = useManuscriptStore((state) => state.restoreNodes);
  const entries = useEntryStore((state) => state.entries);
  const timelineItems = useTimelineStore((state) => state.items);
  const [title, setTitle] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [adding, setAdding] = useState<{ manuscriptId: string; parentId: string | null; kind: ManuscriptNodeKind } | null>(null);
  const [nodeTitle, setNodeTitle] = useState("");
  const [deletedBranch, setDeletedBranch] = useState<ManuscriptNode[] | null>(null);
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [focusMode, setFocusMode] = useState(false);
  const [viewMode, setViewMode] = useState<"write" | "corkboard">("write");
  const [outlineQuery, setOutlineQuery] = useState("");
  const [writingPopup, setWritingPopup] = useState<{ worldId: string; nodeId: string; scope: CreativeScope; selection: ManuscriptTextSelection | null } | null>(null);
  const requestedNodeId = searchParams.get("node");
  useEffect(() => {
    if (!requestedNodeId) return;
    const target = nodes.find((node) => node.id === requestedNodeId);
    if (!target) return;
    let cancelled = false;
    setCurrentManuscript(target.manuscriptId);
    setActiveNode(target.manuscriptId, target.id);
    const boundWorldId = resolveNodeWorldId(target, nodes.filter((item) => item.manuscriptId === target.manuscriptId));
    if (boundWorldId && boundWorldId !== worldId && worlds.some((item) => item.id === boundWorldId && !item.archived)) {
      void switchWorld(boundWorldId);
    }
    void Promise.resolve().then(() => {
      if (!cancelled) setViewMode("write");
    });
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("node");
      return next;
    }, { replace: true });
    return () => { cancelled = true; };
  }, [nodes, requestedNodeId, setActiveNode, setCurrentManuscript, setSearchParams, worldId, worlds]);
  /** 打开当前活动章节的全章创作助手弹层。 */
  function openCreativePanel() {
    if (activeNode) setWritingPopup({ worldId, nodeId: activeNode.id, scope: "chapter", selection: null });
  }
  /** 切换大纲树中指定节点的折叠/展开状态。 */
  function toggleCollapse(nodeId: string) {
    setCollapsedIds((current) => {
      const next = new Set(current);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }
  useEffect(() => {
    /** 处理专注模式快捷键（Ctrl/Cmd+Shift+F 切换与 Esc 退出）。 */
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFocusMode((value) => !value);
      } else if (event.key === "Escape" && focusMode && !writingPopup) {
        setFocusMode(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [focusMode, writingPopup]);

  const activeManuscript = getActiveManuscript(manuscripts, activeManuscriptId, activeManuscriptByWorld, worldId);
  const availableWorlds = useMemo(() => worlds.filter((item) => !item.archived), [worlds]);
  const worldsById = useMemo(() => new Map(availableWorlds.map((item) => [item.id, item])), [availableWorlds]);
  const manuscriptWorlds = useMemo(() => {
    if (!activeManuscript) return [];
    const linked = getManuscriptWorldIds(activeManuscript)
      .map((id) => worldsById.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    return linked.length ? linked : availableWorlds.slice(0, 1);
  }, [activeManuscript, availableWorlds, worldsById]);
  const manuscriptNodes = useMemo(() => activeManuscript ? nodes.filter((node) => node.manuscriptId === activeManuscript.id).sort((a, b) => a.order - b.order) : [], [activeManuscript, nodes]);
  const activeNode = manuscriptNodes.find((node) => node.id === (activeManuscript ? activeNodeByManuscript[activeManuscript.id] : "")) ?? manuscriptNodes.find((node) => node.kind !== "volume") ?? null;
  const activeNodeResolvedWorldId = useMemo(() => resolveNodeWorldId(activeNode, manuscriptNodes), [activeNode, manuscriptNodes]);

  /** 选中指定章节或卷节点；若该节点绑定了所属世界，自动切换至对应世界视图。 */
  function selectNode(node: ManuscriptNode) {
    if (!activeManuscript) return;
    setActiveNode(activeManuscript.id, node.id);
    const boundWorldId = resolveNodeWorldId(node, manuscriptNodes);
    if (boundWorldId && boundWorldId !== worldId && worldsById.has(boundWorldId)) {
      void switchWorld(boundWorldId);
    }
  }

  /** 更新节点属性；若新指定了世界绑定，同步将其关联进当前书稿并切换至该世界。 */
  function updateNodeWithWorldSync(
    nodeId: string,
    patch: Partial<Pick<ManuscriptNode, "title" | "synopsis" | "content" | "status" | "worldId" | "povEntryId" | "characterEntryIds" | "locationEntryIds" | "timelineItemIds" | "creativeRun" | "selectionRun">>,
  ) {
    updateNode(nodeId, patch);
    if (typeof patch.worldId === "string" && patch.worldId && activeManuscript) {
      linkWorldToManuscript(activeManuscript.id, patch.worldId);
      if (patch.worldId !== worldId && worldsById.has(patch.worldId)) {
        void switchWorld(patch.worldId);
      }
    }
  }

  /** 在当前书稿内新建一个世界并立即关联及切换过去。 */
  async function addWorldToManuscript() {
    const name = await dialog.prompt({ message: t("worlds.namePrompt"), confirmLabel: t("common.create") });
    if (!name?.trim()) return;
    const description = await dialog.prompt({
      message: t("worlds.descriptionPrompt"),
      confirmLabel: t("common.continue"),
      defaultValue: "",
      allowEmpty: true,
    });
    if (description === null) return;
    await createWorld(name, description, { linkToActiveManuscript: true });
  }
  const deletedBranchRoot = deletedBranch?.find((node) => !deletedBranch.some((candidate) => candidate.id === node.parentId));
  const referenceEntries = useMemo(() => entries.map((entry) => ({ id: entry.id, title: entry.title, type: entry.type })), [entries]);
  const totalWords = useMemo(() => manuscriptNodes.reduce(
    (sum, node) => sum + (node.wordCount ?? countManuscriptWords(node.content)), 0,
  ), [manuscriptNodes]);
  const visibleOutlineIds = useMemo(() => {
    const term = outlineQuery.trim().toLowerCase();
    if (!term) return null;
    const nodesById = new Map(manuscriptNodes.map((node) => [node.id, node]));
    const visible = new Set<string>();
    for (const node of manuscriptNodes) {
      if (`${node.title} ${node.synopsis}`.toLowerCase().includes(term)) {
        let current: ManuscriptNode | undefined = node;
        while (current) {
          visible.add(current.id);
          current = current.parentId ? nodesById.get(current.parentId) : undefined;
        }
      }
    }
    return visible;
  }, [manuscriptNodes, outlineQuery]);
  const corkboardNodes = useMemo(
    () => manuscriptNodes.filter((node) => node.kind !== "volume"),
    [manuscriptNodes],
  );
  const corkboardWindow = useProgressiveWindow(corkboardNodes, {
    initialCount: 48,
    step: 48,
    resetKey: `${worldId}:${activeManuscript?.id ?? ""}:${viewMode}`,
  });
  const entriesById = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries]);

  /** 提交新建手稿表单并默认创建首章。 */
  function submitManuscript(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const manuscriptId = createManuscript(worldId, title, synopsis);
    createNode(manuscriptId, null, "chapter", t("manuscript.firstChapter"));
    setTitle(""); setSynopsis("");
  }

  /** 提交新建卷/章/场景节点表单。 */
  function submitNode(event: FormEvent) {
    event.preventDefault();
    if (!activeManuscript || !adding || adding.manuscriptId !== activeManuscript.id || !nodeTitle.trim()) return;
    if (adding.parentId && !manuscriptNodes.some((node) => node.id === adding.parentId)) { setAdding(null); return; }
    createNode(activeManuscript.id, adding.parentId, adding.kind, nodeTitle);
    setAdding(null); setNodeTitle("");
  }

  /** 获取当前手稿中指定父节点下的直接子节点列表。 */
  function childrenOf(parentId: string | null) { return manuscriptNodes.filter((node) => node.parentId === parentId); }
  /** 收集指定节点及其所有子孙节点组成的完整分支列表。 */
  function branchOf(nodeId: string) {
    const ids = new Set([nodeId]);
    for (let changed = true; changed;) {
      changed = false;
      for (const node of manuscriptNodes) if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) { ids.add(node.id); changed = true; }
    }
    return manuscriptNodes.filter((node) => ids.has(node.id));
  }
  /** 确认并删除当前活动节点分支，同时保存撤销快照。 */
  async function removeActiveNode() {
    if (!activeNode) return;
    const branch = branchOf(activeNode.id);
    const confirmed = await dialog.confirm({ message: t("manuscript.deleteConfirm", { title: activeNode.title, count: Math.max(0, branch.length - 1) }), danger: true, confirmLabel: t("common.delete") });
    if (!confirmed) return;
    setDeletedBranch(branch);
    deleteNode(activeNode.id);
  }
  /** 通过弹窗提示新建一部手稿并创建默认首章。 */
  async function addManuscript() {
    const name = await dialog.prompt({ title: t("manuscript.newWork"), message: t("manuscript.newWorkPrompt"), placeholder: t("manuscript.titleLabel") });
    if (!name) return;
    const manuscriptId = createManuscript(worldId, name);
    createNode(manuscriptId, null, "chapter", t("manuscript.firstChapter"));
  }
  /** 弹窗提示并重命名当前活动手稿。 */
  async function renameManuscript() {
    if (!activeManuscript) return;
    const name = await dialog.prompt({ title: t("manuscript.renameWork"), message: t("manuscript.renameWorkPrompt"), defaultValue: activeManuscript.title, placeholder: t("manuscript.titleLabel") });
    if (!name?.trim()) return;
    updateManuscript(activeManuscript.id, { title: name.trim() });
  }
  /** 二次确认后删除当前活动手稿并清理局部交互状态。 */
  async function removeManuscript() {
    if (!activeManuscript) return;
    if (!await dialog.confirm({ message: t("manuscript.deleteWorkConfirm", { title: activeManuscript.title }), danger: true, confirmLabel: t("common.delete") })) return;
    deleteManuscript(activeManuscript.id);
    setAdding(null); setDeletedBranch(null); setWritingPopup(null);
  }
  /** 递归渲染大纲树节点条目，支持拖拽排序、上下移动与折叠展开。 */
  function renderNode(node: ManuscriptNode, depth = 0): ReactNode {
    if (visibleOutlineIds && !visibleOutlineIds.has(node.id)) return null;
    const children = childrenOf(node.id);
    const siblings = childrenOf(node.parentId);
    const siblingIndex = siblings.findIndex((item) => item.id === node.id);
    const collapsed = visibleOutlineIds ? false : collapsedIds.has(node.id);
    const nodeWords = node.wordCount ?? countManuscriptWords(node.content);
    const boundWorld = node.worldId ? worldsById.get(node.worldId) : undefined;
    return <div key={node.id}>
      <div onDragOver={(event) => { if (draggedNodeId) event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); if (draggedNodeId) reorderNode(draggedNodeId, node.id); setDraggedNodeId(null); }} className={`group flex min-h-10 w-full items-center rounded-xl text-sm transition ${draggedNodeId === node.id ? "opacity-45" : ""} ${activeNode?.id === node.id ? "bg-[var(--accent-soft)] text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"}`} style={{ paddingLeft: `${4 + depth * 18}px` }}>
        <span draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; setDraggedNodeId(node.id); }} onDragEnd={() => setDraggedNodeId(null)} title={t("manuscript.dragToReorder")} className="cursor-grab p-1 text-[var(--text-faint)] opacity-0 group-hover:opacity-100"><GripVertical size={13} /></span><button type="button" onClick={() => selectNode(node)} className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left"><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: STATUS_DOT_COLORS[node.status] }} aria-hidden="true" /><span className="text-[var(--text-faint)]"><NodeIcon kind={node.kind} /></span><span className="min-w-0 flex-1 truncate font-medium">{node.title}</span></button>{boundWorld ? <span className="mr-1 max-w-20 shrink-0 truncate rounded-full bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-faint)]">{boundWorld.name}</span> : null}{node.kind !== "volume" && nodeWords > 0 ? <span className="mr-1.5 shrink-0 text-[10px] tabular-nums text-[var(--text-faint)]">{nodeWords}</span> : null}
        <span className="hidden items-center pr-1 group-hover:flex group-focus-within:flex"><button type="button" aria-label={t("manuscript.moveUp")} disabled={siblingIndex === 0} onClick={() => moveNode(node.id, -1)} className="rounded p-1 hover:bg-[var(--surface-solid)] disabled:opacity-25"><ArrowUp size={12} /></button><button type="button" aria-label={t("manuscript.moveDown")} disabled={siblingIndex === siblings.length - 1} onClick={() => moveNode(node.id, 1)} className="rounded p-1 hover:bg-[var(--surface-solid)] disabled:opacity-25"><ArrowDown size={12} /></button></span>{children.length > 0 ? <button type="button" onClick={(event) => { event.stopPropagation(); toggleCollapse(node.id); }} aria-expanded={!collapsed} aria-label={collapsed ? t("manuscript.expandNode") : t("manuscript.collapseNode")} className="mr-1.5 flex items-center gap-1 rounded-md p-1 text-[var(--text-faint)] hover:bg-[var(--surface-solid)] hover:text-[var(--text)]">{collapsed ? <span className="text-[10px] font-semibold tabular-nums">{children.length}</span> : null}<ChevronRight size={13} className={`transition-transform ${collapsed ? "" : "rotate-90"}`} /></button> : node.kind !== "scene" ? <ChevronRight size={13} className="mr-2 text-[var(--text-faint)] opacity-45" /> : null}
      </div>
      {!collapsed ? children.map((child) => renderNode(child, depth + 1)) : null}
    </div>;
  }

  if (!activeManuscript) return <MotionPage className="flex min-h-[calc(100vh-8rem)] items-center justify-center py-4 sm:py-8"><section className="ws-welcome-sheet grid w-full max-w-5xl overflow-hidden rounded-[1.8rem] border border-[var(--border-strong)] bg-[var(--surface-solid)] lg:grid-cols-[1.05fr_.95fr]">
    <div className="ws-welcome-intro flex flex-col justify-between gap-6 border-b border-[var(--border)] p-5 sm:p-8 lg:min-h-[30rem] lg:border-b-0 lg:border-r lg:p-10"><div><p className="ws-eyebrow">{t("manuscript.emptyEyebrow")}</p><h1 className="ws-display mt-4 max-w-md text-3xl font-semibold leading-tight sm:text-4xl">{t("manuscript.emptyTitle")}</h1><p className="mt-5 max-w-md text-sm leading-7 text-[var(--text-muted)]">{t("manuscript.emptyDescription")}</p></div><button type="button" onClick={() => navigate("/entries")} className="w-fit text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text)]">{t("manuscript.continueWorldbuilding")} →</button></div>
    <form onSubmit={submitManuscript} className="flex flex-col justify-center p-5 sm:p-8 lg:p-10"><BookOpenText size={24} className="text-[var(--accent)]" /><h2 className="ws-display mt-5 text-2xl font-semibold">{t("manuscript.createTitle")}</h2><label className="mt-7 text-xs font-semibold text-[var(--text-faint)]">{t("manuscript.titleLabel")}<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} className="ws-input mt-2 h-12 w-full rounded-xl px-4 text-sm" /></label><label className="mt-4 text-xs font-semibold text-[var(--text-faint)]">{t("manuscript.synopsisLabel")}<textarea value={synopsis} onChange={(event) => setSynopsis(event.target.value)} rows={3} className="ws-input mt-2 w-full resize-none rounded-xl px-4 py-3 text-sm" /></label><button type="submit" disabled={!title.trim()} className="ws-button-primary mt-6 h-12 rounded-full px-6 text-sm font-semibold disabled:opacity-40">{t("manuscript.createAction")}</button></form>
  </section></MotionPage>;

  const activeNodeWords = activeNode ? (activeNode.wordCount ?? countManuscriptWords(activeNode.content)) : 0;
  const activeReadingMinutes = Math.max(1, Math.ceil(activeNodeWords / 300));

  return <MotionPage className="pb-6 pt-1">{!focusMode ? <ManuscriptEpigraph /> : null}<div className="mb-3 flex flex-wrap items-end justify-between gap-3 pb-3"><div><p className="ws-eyebrow">{t("manuscript.eyebrow")}</p><div className="mt-1 flex items-center gap-1"><SelectMenu value={activeManuscript.id} onChange={(manuscriptId) => { void switchManuscript(manuscriptId); setAdding(null); setNodeTitle(""); setWritingPopup(null); }} ariaLabel={t("manuscript.eyebrow")} options={manuscripts.map((item) => ({ value: item.id, label: item.title }))} className="min-w-44 max-w-sm" buttonClassName="border-0 bg-transparent px-1 ws-display text-2xl font-semibold shadow-none" /><button type="button" onClick={() => void renameManuscript()} aria-label={t("manuscript.renameWork")} className="rounded-full p-1.5 text-[var(--text-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"><Pencil size={14} /></button><button type="button" onClick={() => void addManuscript()} aria-label={t("manuscript.newWork")} className="rounded-full p-1.5 text-[var(--text-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"><Plus size={15} /></button></div><div className="mt-2 flex flex-wrap items-center gap-1.5"><span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-faint)]"><Globe size={12} aria-hidden="true" />{t("manuscript.worldsInWork")}</span>{manuscriptWorlds.map((item) => (<button key={item.id} type="button" aria-pressed={item.id === worldId} onClick={() => void switchWorld(item.id)} className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${item.id === worldId ? "ws-chip-active border-[var(--accent)] text-[var(--text)]" : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}>{item.name}</button>))}<button type="button" onClick={() => void addWorldToManuscript()} aria-label={t("worlds.addToManuscript")} title={t("worlds.addToManuscript")} className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"><Plus size={12} />{t("worlds.addShort")}</button></div>{activeManuscript.targetWordCount ? <div className="mt-2 flex items-center gap-2"><span className="h-1 w-36 overflow-hidden rounded-full bg-[var(--surface-muted)]"><span className="block h-full rounded-full bg-[var(--accent)] transition-[width]" style={{ width: `${Math.min(100, totalWords / activeManuscript.targetWordCount * 100)}%` }} /></span><span className="text-[10px] text-[var(--text-faint)]">{Math.round(totalWords / activeManuscript.targetWordCount * 100)}%</span></div> : null}</div><div className="relative flex flex-wrap items-center gap-2"><p className="text-xs tabular-nums text-[var(--text-faint)]">{t("manuscript.totalWords", { count: totalWords })}</p><LayoutGroup id="manuscript-view-mode"><div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-0.5">{([
      { id: "write" as const, label: t("manuscript.viewWrite"), icon: PenLine },
      { id: "corkboard" as const, label: t("manuscript.viewCorkboard"), icon: LayoutGrid },
    ]).map((mode) => {
      const Icon = mode.icon;
      const active = viewMode === mode.id;
      return <button key={mode.id} type="button" onClick={() => setViewMode(mode.id)} aria-pressed={active} className={`relative flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${active ? "text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>{active ? <motion.span layoutId="manuscript-view-pill" transition={reduceMotion ? { duration: 0 } : swissSpring} className="ws-pill-glide" /> : null}<Icon size={13} className="relative z-10" /><span className="relative z-10">{mode.label}</span></button>;
    })}</div></LayoutGroup><button type="button" onClick={() => setFocusMode((value) => !value)} aria-pressed={focusMode} aria-label={focusMode ? t("manuscript.exitFocusMode") : t("manuscript.focusMode")} title={focusMode ? t("manuscript.exitFocusMode") : t("manuscript.focusMode")} className="ws-button-secondary flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold">{focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}<span className="hidden xl:inline">{focusMode ? t("manuscript.exitFocusMode") : t("manuscript.focusMode")}</span></button><details className="group"><summary aria-label={t("manuscript.workSettings")} className="ws-button-secondary flex h-9 cursor-pointer list-none items-center justify-center rounded-full px-3"><Settings2 size={14} /></summary><div className="ws-dropdown-surface ws-popover-enter absolute right-0 top-11 z-30 w-80 p-4"><p className="text-xs font-semibold text-[var(--text-faint)]">{t("manuscript.workTitle")}</p><div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] px-3 py-2"><span className="min-w-0 truncate text-sm font-medium">{activeManuscript.title}</span><button type="button" onClick={() => void renameManuscript()} className="shrink-0 text-xs font-semibold text-[var(--accent)]">{t("common.rename")}</button></div><label className="mt-3 block text-xs font-semibold text-[var(--text-faint)]">{t("manuscript.synopsisLabel")}<textarea value={activeManuscript.synopsis} onChange={(event) => updateManuscript(activeManuscript.id, { synopsis: event.target.value })} rows={3} className="ws-input mt-2 w-full resize-none rounded-xl px-3 py-2 text-sm" /></label><div className="mt-3 grid grid-cols-2 gap-3"><label className="text-xs font-semibold text-[var(--text-faint)]">{t("manuscript.workStatus")}<SelectMenu value={activeManuscript.status} onChange={(status) => updateManuscript(activeManuscript.id, { status: status as ManuscriptStatus })} ariaLabel={t("manuscript.workStatus")} options={(["planning", "drafting", "revising", "complete"] as ManuscriptStatus[]).map((status) => ({ value: status, label: t(`manuscript.workStatus.${status}`) }))} className="mt-2 h-10 w-full" /></label><label className="text-xs font-semibold text-[var(--text-faint)]">{t("manuscript.targetWords")}<input type="number" min="0" step="1000" value={activeManuscript.targetWordCount ?? ""} onChange={(event) => updateManuscript(activeManuscript.id, { targetWordCount: event.target.value ? Math.max(0, Number(event.target.value)) : null })} className="ws-input mt-2 h-10 w-full rounded-xl px-3 text-sm" /></label></div><button type="button" onClick={() => void removeManuscript()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full py-2 text-xs font-semibold text-[var(--text-muted)] hover:bg-red-500/10 hover:text-[var(--danger)]"><Trash2 size={13} />{t("manuscript.deleteWork")}</button></div></details>{activeNode && activeNode.kind !== "volume" ? <button type="button" onClick={openCreativePanel} aria-label={passageText.chapterOpen} title={passageText.chapterOpen} className="ws-button-secondary flex h-9 w-9 items-center justify-center rounded-full"><Sparkles size={14} /></button> : null}<button type="button" onClick={() => downloadManuscriptMarkdown(activeManuscript, manuscriptNodes)} className="ws-button-secondary flex h-9 items-center gap-2 rounded-full px-3 text-xs font-semibold"><Download size={14} />{t("manuscript.export")}</button></div></div>
    <div className="ws-editorial-rule mb-4" />
    <div data-view={viewMode} className={`ws-manuscript-desk grid min-h-[calc(100vh-11rem)] overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--surface-solid)] ${focusMode ? "!grid-cols-1" : viewMode === "write" ? "xl:grid-cols-[17rem_minmax(0,1fr)_20rem]" : ""}`}>
      {!focusMode ? <div style={{ background: "var(--accent-softer)" }} className="border-b border-[var(--border)] xl:border-b-0 xl:border-r"><div className="px-3 pt-3"><label className="ws-input flex h-8 items-center gap-2 rounded-full px-3"><Search size={12} className="text-[var(--text-faint)]" /><input value={outlineQuery} onChange={(event) => setOutlineQuery(event.target.value)} placeholder={t("manuscript.filterOutline")} aria-label={t("manuscript.filterOutline")} className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label></div><aside className="p-3"><div className="flex items-center justify-between px-2 py-2"><span className="text-xs font-semibold uppercase tracking-[.12em] text-[var(--text-faint)]">{t("manuscript.structure")}</span><button type="button" onClick={() => { setAdding({ manuscriptId: activeManuscript.id, parentId: null, kind: "volume" }); setNodeTitle(""); }} className="rounded-full p-2 text-[var(--text-muted)] hover:bg-[var(--surface-muted)]" aria-label={t("manuscript.addVolume")}><Plus size={15} /></button></div><div className="max-h-[40vh] overflow-y-auto xl:max-h-[calc(100vh-18rem)]">{childrenOf(null).map((node) => renderNode(node))}</div>
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3"><button type="button" onClick={() => { setAdding({ manuscriptId: activeManuscript.id, parentId: activeNode?.kind === "volume" ? activeNode.id : null, kind: "chapter" }); setNodeTitle(""); }} className="ws-button-secondary h-9 rounded-full px-3 text-xs font-semibold"><Plus size={13} className="mr-1 inline" />{t("manuscript.chapter")}</button><button type="button" disabled={!activeNode || activeNode.kind === "volume"} onClick={() => activeNode && setAdding({ manuscriptId: activeManuscript.id, parentId: activeNode.kind === "scene" ? activeNode.parentId : activeNode.id, kind: "scene" })} className="ws-button-secondary h-9 rounded-full px-3 text-xs font-semibold disabled:opacity-35"><Plus size={13} className="mr-1 inline" />{t("manuscript.scene")}</button></div>
        {adding && adding.manuscriptId === activeManuscript.id ? <form onSubmit={submitNode} className="mt-3 rounded-xl bg-[var(--surface-muted)] p-3"><p className="text-xs font-semibold">{t(`manuscript.add.${adding.kind}`)}</p><input autoFocus value={nodeTitle} onChange={(event) => setNodeTitle(event.target.value)} className="ws-input mt-2 h-9 w-full rounded-lg px-3 text-xs" /><div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => setAdding(null)} className="px-2 text-xs text-[var(--text-muted)]">{t("common.cancel")}</button><button type="submit" className="ws-button-primary h-8 rounded-full px-3 text-xs">{t("manuscript.addAction")}</button></div></form> : null}
        {activeNode ? <button type="button" onClick={() => void removeActiveNode()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-full py-2 text-xs font-semibold text-[var(--text-muted)] hover:bg-red-500/10 hover:text-[var(--danger)]"><Trash2 size={13} />{t("manuscript.deleteSection")}</button> : null}
        {deletedBranch && deletedBranchRoot?.manuscriptId === activeManuscript.id && (!deletedBranchRoot.parentId || manuscriptNodes.some((node) => node.id === deletedBranchRoot.parentId)) ? <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] p-3 text-xs text-[var(--text-muted)]"><p>{t("manuscript.deleted", { title: deletedBranchRoot.title })}</p><button type="button" onClick={() => { restoreNodes(deletedBranch); setDeletedBranch(null); }} className="mt-2 flex items-center gap-1 font-semibold text-[var(--text)]"><RotateCcw size={13} />{t("common.undo")}</button></div> : null}
      </aside></div> : null}
      {viewMode === "corkboard" ? <main className="ws-manuscript-paper min-w-0 p-5 sm:p-7">
        {corkboardNodes.length === 0 ? <div className="flex min-h-[30rem] items-center justify-center text-sm text-[var(--text-faint)]">{t("manuscript.chooseSection")}</div> : <><motion.div key={activeManuscript.id} variants={reduceMotion ? undefined : listContainer} initial={reduceMotion ? false : "initial"} animate="animate" className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {corkboardWindow.visibleItems.map((node, index) => {
            const nodeWords = node.wordCount ?? countManuscriptWords(node.content);
            const povEntry = node.povEntryId ? entriesById.get(node.povEntryId) : undefined;
            const nodeBoundWorldId = resolveNodeWorldId(node, manuscriptNodes);
            const nodeBoundWorld = nodeBoundWorldId ? worldsById.get(nodeBoundWorldId) : undefined;
            const selected = activeNode?.id === node.id;
            return <motion.article key={node.id} variants={reduceMotion ? undefined : listItem} className={`ws-card flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-colors ${selected ? "border-[var(--accent)] bg-[var(--surface-solid)]" : "border-[var(--border)] bg-[var(--surface-solid)]"}`}>
              <div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[.12em] text-[var(--text-faint)]">
                  <span className="tabular-nums">{String(index + 1).padStart(2, "0")} · {t(`manuscript.kind.${node.kind}`)}</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STATUS_DOT_COLORS[node.status] }} aria-hidden="true" />{t(`manuscript.status.${node.status}`)}</span>
                </div>
                <button type="button" onClick={() => { selectNode(node); setViewMode("write"); }} className="ws-display mt-2 block w-full truncate text-left text-lg font-semibold text-[var(--text)] hover:text-[var(--accent)]">{node.title}</button>
                <textarea value={node.synopsis} onChange={(event) => updateNode(node.id, { synopsis: event.target.value })} placeholder={t("manuscript.synopsisPlaceholder")} rows={3} aria-label={`${node.title} ${t("manuscript.synopsisLabel")}`} className="ws-input mt-2.5 w-full resize-none rounded-xl px-3 py-2 text-xs leading-relaxed" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-[11px] text-[var(--text-faint)]">
                <div className="flex min-w-0 items-center gap-1.5">
                  {nodeBoundWorld ? <span className="truncate rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 font-medium text-[var(--text-muted)]">{nodeBoundWorld.name}</span> : null}
                  {povEntry ? <span className="truncate rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]">{povEntry.title}</span> : null}
                  <span className="tabular-nums">{t("manuscript.nodeWords", { count: nodeWords })}</span>
                </div>
                <button type="button" onClick={() => { selectNode(node); setViewMode("write"); }} className="shrink-0 font-semibold text-[var(--accent)] hover:text-[var(--accent-strong)]">{t("manuscript.viewWrite")} →</button>
              </div>
            </motion.article>;
          })}
        </motion.div><ProgressiveWindowFooter hasMore={corkboardWindow.hasMore} remainingCount={corkboardWindow.remainingCount} onShowMore={corkboardWindow.showMore} onShowAll={corkboardWindow.showAll} sentinelRef={corkboardWindow.sentinelRef} /></>}
      </main> : <main className={`ws-manuscript-paper min-w-0 px-4 py-5 sm:px-7 lg:px-10 ${focusMode ? "mx-auto w-full max-w-4xl py-8" : ""}`}>{activeNode ? <><header className="mx-auto mb-5 max-w-4xl"><div className="flex flex-wrap items-end justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-xs text-[var(--text-faint)]">{t(`manuscript.kind.${activeNode.kind}`)}</p><input value={activeNode.title} onChange={(event) => updateNode(activeNode.id, { title: event.target.value })} className="ws-display mt-1 w-full border-0 bg-transparent text-3xl font-semibold outline-none" /></div><div className="flex items-center gap-2"><span className="rounded-full bg-[var(--surface-muted)] px-3 py-1.5 text-xs tabular-nums text-[var(--text-faint)]">{t("manuscript.nodeWords", { count: activeNodeWords })}</span>{activeNode.kind !== "volume" && activeNodeWords > 0 ? <span className="rounded-full bg-[var(--surface-muted)] px-3 py-1.5 text-xs tabular-nums text-[var(--text-faint)]">{t("manuscript.readingTime", { minutes: activeReadingMinutes })}</span> : null}</div></div><input value={activeNode.synopsis} onChange={(event) => updateNode(activeNode.id, { synopsis: event.target.value })} placeholder={t("manuscript.synopsisPlaceholder")} className="mt-3 w-full border-0 bg-transparent text-sm text-[var(--text-muted)] outline-none placeholder:text-[var(--text-faint)]" /></header>{activeNode.kind === "volume" ? <div className="mx-auto max-w-4xl border-y border-[var(--border)] py-16 text-center text-sm text-[var(--text-faint)]">{t("manuscript.volumeHint")}</div> : <ManuscriptPassageEditor key={`${worldId}:${activeNode.id}`} node={activeNode} onChange={(content) => updateNode(activeNode.id, { content })} referenceEntries={referenceEntries} onAiAssist={(selection) => setWritingPopup({ worldId, nodeId: activeNode.id, scope: "selection", selection })} />}</> : <div className="flex min-h-[30rem] items-center justify-center text-sm text-[var(--text-faint)]">{t("manuscript.chooseSection")}</div>}</main>}
      {!focusMode && viewMode === "write" ? (activeNode ? <div className="ws-manuscript-tools min-w-0 border-t border-[var(--border)] xl:border-l xl:border-t-0"><ManuscriptInspector node={activeNode} entries={entries} timelineItems={timelineItems} worlds={availableWorlds} inheritedWorldId={activeNode.parentId ? activeNodeResolvedWorldId : null} onChange={(patch) => updateNodeWithWorldSync(activeNode.id, patch)} />{(activeNode.creativeRun || activeNode.selectionRun) && activeNode.kind !== "volume" ? <div className="flex flex-wrap gap-2 border-t border-[var(--border)] p-4">{activeNode.creativeRun ? <button type="button" onClick={openCreativePanel} className="ws-button-secondary flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold"><Sparkles size={13} />{passageText.chapterTitle}</button> : null}{activeNode.selectionRun ? <button type="button" onClick={() => setWritingPopup({ worldId, nodeId: activeNode.id, scope: "selection", selection: null })} className="ws-button-secondary flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold"><Sparkles size={13} />{passageText.localResume}</button> : null}</div> : null}</div> : <div className="hidden xl:block" />) : null}
      {writingPopup && activeNode && activeNode.kind !== "volume" && writingPopup.nodeId === activeNode.id && writingPopup.worldId === worldId ? <ManuscriptWritingPopover key={worldId + ":" + activeNode.id + ":" + writingPopup.scope} scope={writingPopup.scope} selection={writingPopup.selection} title={activeNode.title} onClose={() => setWritingPopup(null)}><CreativeFlowPanel key={writingPopup.selection ? writingPopup.selection.from + ":" + writingPopup.selection.to + ":" + writingPopup.selection.content : "chapter"} scope={writingPopup.scope} worldId={worldId} world={world} manuscript={activeManuscript} node={activeNode} nodes={manuscriptNodes} entries={entries} timelineItems={timelineItems} textSelection={writingPopup.selection} onClearSelection={() => setWritingPopup(null)} /></ManuscriptWritingPopover> : null}
    </div>
  </MotionPage>;
}
