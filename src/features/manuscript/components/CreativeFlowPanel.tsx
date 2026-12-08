import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, FileCheck2, RotateCcw, Sparkles, Square, X } from "lucide-react";
import { useI18n } from "../../../shared/i18n";
import { entryContentToMarkdown, importedContentToDocument } from "../../entries/utils/entryDocument";
import { RichTextReadView } from "../../entries/components/RichTextReadView";
import type { Entry } from "../../entries/types";
import type { TimelineItem } from "../../timeline/types";
import type { WorldProfile } from "../../world/types";
import {
  auditMessages, buildCreativeContext, canRestoreCreativeRun, creativeCandidate, creativeCandidateToDocument,
  draftMessages, isCreativeCandidateReviewed, isCreativeRunStale,
  MAX_CREATIVE_PROSE_CHARS, MAX_SECTION_CONTEXT_CHARS, planMessages,
  CreativeModelError, requestCreativeCompletion, resolveCreativeEndpoint, revisionMessages, type CreativeRun, type ModelConnection,
} from "../creativeFlow";
import { useMapStore } from "../../map/stores/useMapStore";
import { useManuscriptStore } from "../stores/useManuscriptStore";
import { waitForManuscriptStateWrites } from "../stores/normalizedManuscriptStateStorage";
import type { Manuscript, ManuscriptNode } from "../types";
import { mergePassages, parsePassageResponse, passageRevisionMessages } from "../passageRevision";
import { passageLabels } from "../passageLabels";
import { mergeSelection, selectedText, selectionMatchesBaseline, selectionReplacementDocument, selectionRevisionMessages } from "../selectionRevision";
import type { ManuscriptTextSelection } from "../manuscriptTextSelection";
import { isSelectionRun, type CreativeScope } from "../creativeRun";
import "./creativeFlow.css";

type Props = { scope: CreativeScope; worldId: string; world: WorldProfile; manuscript: Manuscript; node: ManuscriptNode; nodes: ManuscriptNode[]; entries: Entry[]; timelineItems: TimelineItem[]; textSelection?: ManuscriptTextSelection | null; onClearSelection?: () => void };
const ENDPOINT_KEY = "world-studio.creative-endpoint";
const MODEL_KEY = "world-studio.creative-model";
let apiKeyInMemory = "";
type Stage = "plan" | "draft" | "audit" | "revision";
/** 安全读取 localStorage 中存储的连接配置项。 */
function storedSetting(key: string) { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } }

/** 渲染手稿全章创作与划词修改的 AI 协同工作流面板。 */
export function CreativeFlowPanel({ scope, worldId, world, manuscript, node, nodes, entries, timelineItems, textSelection, onClearSelection }: Props) {
  const { locale, t } = useI18n();
  const passageText = passageLabels[locale];
  const localRevision = scope === "selection";
  const runKey = localRevision ? "selectionRun" : "creativeRun";
  const storedRun = isSelectionRun(node[runKey]) === localRevision ? node[runKey] : undefined;
  const [endpoint, setEndpoint] = useState(() => storedSetting(ENDPOINT_KEY));
  const [model, setModel] = useState(() => storedSetting(MODEL_KEY));
  const [apiKey, setApiKey] = useState(() => apiKeyInMemory);
  const [connectionOpen, setConnectionOpen] = useState(() => !storedSetting(ENDPOINT_KEY) || !storedSetting(MODEL_KEY));
  const [guidance, setGuidance] = useState(textSelection && storedRun?.acceptedContent ? "" : storedRun?.guidance ?? "");
  const [busy, setBusy] = useState<Stage | "save" | null>(null);
  const [error, setError] = useState("");
  const requestEndpoint = useMemo(() => {
    try { const url = resolveCreativeEndpoint(endpoint); return `${url.origin}${url.pathname}`; }
    catch { return ""; }
  }, [endpoint]);
  const mapSnapshots = useMapStore((state) => state.snapshots);
  const generatedMaps = useMapStore((state) => state.generatedMaps);
  const controller = useRef<AbortController | null>(null);
  const context = useMemo(
    () => buildCreativeContext({ worldId, world, manuscript, node, nodes, entries, timelineItems, mapSnapshots, generatedMaps }),
    [worldId, world, manuscript, node, nodes, entries, timelineItems, mapSnapshots, generatedMaps],
  );
  const [previousAcceptedRun] = useState(() => storedRun?.acceptedContent ? storedRun.id : null);
  const run = textSelection && storedRun?.acceptedContent && storedRun.id === previousAcceptedRun ? undefined : storedRun;
  const candidate = run ? creativeCandidate(run) : "";
  const hasCandidate = Boolean(run && (run.candidate !== undefined || run.revision !== undefined || run.draft !== undefined));
  const accepted = Boolean(run?.acceptedContent);
  const canRestore = Boolean(run && canRestoreCreativeRun(run, node));
  const stale = Boolean(run && !accepted && isCreativeRunStale(run, context, node, worldId, manuscript.id));
  const reviewed = Boolean(run && isCreativeCandidateReviewed(run));
  const selectionChanged = Boolean(textSelection && textSelection.baseline !== node.content);
  const differentSelection = Boolean(textSelection && run && (run.selection?.from !== textSelection.from || run.selection?.to !== textSelection.to || run.selection?.content !== textSelection.content));
  const language = locale === "zh-CN" ? "Chinese" : "English";
  const buttonClass = "ws-button-secondary inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40";

  useEffect(() => () => { controller.current?.abort(); }, []);
  // A world switch can keep this shared chapter mounted.
  useEffect(() => () => { controller.current?.abort(); }, [worldId]);
  useEffect(() => {
    try { localStorage.setItem(ENDPOINT_KEY, endpoint); localStorage.setItem(MODEL_KEY, model); } catch { /* Optional convenience only. */ }
  }, [endpoint, model]);

  /** 持久化当前作用域对应的创作运行记录并等待写入完成。 */
  async function save(next: CreativeRun | undefined) {
    if (next && isSelectionRun(next) !== localRevision) throw new Error(passageText.invalid);
    useManuscriptStore.getState().updateNode(node.id, { [runKey]: next });
    await waitForManuscriptStateWrites();
  }
  /** 校验并返回模型连接配置，同时折叠连接设置面板。 */
  function connection(): ModelConnection {
    if (!endpoint.trim() || !model.trim()) throw new Error(t("creative.connectionRequired"));
    setConnectionOpen(false);
    return { endpoint, model, apiKey };
  }
  /** 创建并记录新的请求中止控制器，重置错误提示。 */
  function start() { const active = new AbortController(); controller.current = active; setError(""); return active; }
  /** 处理请求或校验异常，按错误类型更新提示并必要时展开连接配置。 */
  function fail(cause: unknown, active?: AbortController) {
    if (active?.signal.aborted) return;
    if (cause instanceof CreativeModelError) {
      setConnectionOpen(true);
      setError(`${t(`creative.error.${cause.code}`, { status: cause.status ?? "" })}${cause.detail ? ` ${t("creative.error.provider", { detail: cause.detail })}` : ""}`);
    } else setError(cause instanceof Error ? cause.message : String(cause));
  }
  /** 在当前请求仍为活动控制器时清理忙碌状态与控制器引用。 */
  function finish(active: AbortController) { if (controller.current === active) { controller.current = null; setBusy(null); } }
  /** 构建包含当前节点基线正文、状态与上下文的新创作运行基线。 */
  function baseline(): CreativeRun {
    return { id: crypto.randomUUID(), worldId, manuscriptId: manuscript.id, nodeId: node.id, createdAt: new Date().toISOString(), baselineContent: node.content, baselineStatus: node.status, context, guidance };
  }
  /** 校验候选正文长度是否超出模型处理上限。 */
  function checkProse(prose: string) { if (prose.length > MAX_CREATIVE_PROSE_CHARS) throw new Error(t("creative.sectionTooLong")); }
  /** 对当前候选正文发起连贯性审稿并保存审稿结果。 */
  async function review(next: CreativeRun, provider: ModelConnection, active: AbortController) {
    const prose = creativeCandidate(next);
    checkProse(prose);
    setBusy("audit");
    const audit = await requestCreativeCompletion(provider, auditMessages(next.context, prose, next.plan ?? "", language), active.signal);
    if (!active.signal.aborted) await save({ ...next, audit, auditedCandidate: prose });
  }

  /** 执行全章“规划 -> 起草 -> 审稿”多阶段创作流水线。 */
  async function runPipeline() {
    if (localRevision || busy || accepted || stale || run?.draft || run?.passages || run?.selection) return;
    const active = start();
    try {
      const provider = connection();
      if (entryContentToMarkdown(node.content).length > MAX_SECTION_CONTEXT_CHARS - 1000) throw new Error(t("creative.sectionTooLong"));
      let next = run ?? baseline();
      if (!next.plan) {
        setBusy("plan");
        await save(next);
        const plan = await requestCreativeCompletion(provider, planMessages(next.context, next.guidance ?? "", language), active.signal);
        if (active.signal.aborted) return;
        next = { ...next, plan };
        await save(next);
      }
      setBusy("draft");
      const draft = await requestCreativeCompletion(provider, draftMessages(next.context, next.plan!, language), active.signal);
      if (active.signal.aborted) return;
      checkProse(draft);
      next = { ...next, draft, candidate: draft, audit: undefined, auditedCandidate: undefined };
      await save(next);
      if (!active.signal.aborted) await review(next, provider, active);
    } catch (cause) { fail(cause, active); }
    finally { finish(active); }
  }
  /** 请求模型改写旧版段落选区，合并结果并触发审稿。 */
  async function generatePassages(next: CreativeRun, direction: string, provider: ModelConnection, active: AbortController) {
    if (!next.passages) return;
    setBusy("revision");
    const response = await requestCreativeCompletion(provider, passageRevisionMessages(next.context, next.passages, direction, language), active.signal);
    if (active.signal.aborted) return;
    let passages;
    try { passages = parsePassageResponse(response, next.passages); }
    catch { throw new Error(passageText.invalid); }
    const revision = entryContentToMarkdown(mergePassages(next.baselineContent, passages)).trim();
    checkProse(revision);
    const proposed = { ...next, passages, revision, candidate: revision, audit: undefined, auditedCandidate: undefined };
    await save(proposed);
    if (!active.signal.aborted) await review(proposed, provider, active);
  }
  /** 请求模型改写划词文本选区，合并到完整正文预览并触发审稿。 */
  async function generateSelection(next: CreativeRun, direction: string, provider: ModelConnection, active: AbortController) {
    if (!next.selection) return;
    setBusy("revision");
    const replacement = await requestCreativeCompletion(provider, selectionRevisionMessages(next.context, next.selectedRevision ?? selectedText(next.selection), direction, language), active.signal);
    if (active.signal.aborted) return;
    let candidateDocument: string;
    try { candidateDocument = mergeSelection(next.selection, replacement); }
    catch { throw new Error(passageText.invalid); }
    const revision = entryContentToMarkdown(candidateDocument).trim();
    checkProse(revision);
    const proposed = { ...next, selectedRevision: replacement, revision, candidate: revision, audit: undefined, auditedCandidate: undefined };
    await save(proposed);
    if (!active.signal.aborted) await review(proposed, provider, active);
  }
  /** 发起划词或段落选区的局部修改流程并保存基线状态。 */
  async function reviseSelection() {
    if (!localRevision || busy || accepted || stale || (run && ((!run.selection && !run.passages) || hasCandidate)) || (!run && (!textSelection || selectionChanged)) || !(run?.guidance ?? guidance).trim()) return;
    const active = start();
    try {
      const provider = connection();
      checkProse(entryContentToMarkdown(node.content));
      const next = run ?? { ...baseline(), selection: { from: textSelection!.from, to: textSelection!.to, content: textSelection!.content } };
      setBusy("revision");
      await save(next);
      if (!active.signal.aborted) {
        if (next.selection) await generateSelection(next, next.guidance ?? "", provider, active);
        else await generatePassages(next, next.guidance ?? "", provider, active);
      }
    } catch (cause) { fail(cause, active); }
    finally { finish(active); }
  }

  /** 对当前章节已有正文直接执行审稿检查。 */
  async function auditExisting() {
    if (localRevision || run || busy) return;
    const active = start();
    try {
      const provider = connection();
      const prose = entryContentToMarkdown(node.content).trim();
      if (!prose) throw new Error(t("creative.emptySection"));
      checkProse(prose);
      const next = { ...baseline(), candidate: prose };
      setBusy("audit");
      await save(next);
      if (!active.signal.aborted) await review(next, provider, active);
    } catch (cause) { fail(cause, active); }
    finally { finish(active); }
  }
  /** 根据审稿意见对当前候选内容执行一轮修订并重新审稿。 */
  async function revise() {
    if (!run?.audit?.trim() || !reviewed || stale || busy || accepted) return;
    const active = start();
    try {
      const provider = connection();
      setBusy("revision");
      if (run.selection) { await generateSelection(run, run.audit, provider, active); return; }
      if (run.passages) { await generatePassages(run, run.audit, provider, active); return; }
      const revision = await requestCreativeCompletion(provider, revisionMessages(run.context, candidate, run.audit, language), active.signal);
      if (active.signal.aborted) return;
      checkProse(revision);
      const next = { ...run, revision, candidate: revision, audit: undefined, auditedCandidate: undefined };
      await save(next);
      if (!active.signal.aborted) await review(next, provider, active);
    } catch (cause) { fail(cause, active); }
    finally { finish(active); }
  }
  /** 对已编辑或未审稿的候选内容重新发起审稿请求。 */
  async function retryAudit() {
    if (!run || !candidate.trim() || stale || busy || accepted) return;
    const active = start();
    try { await review(run, connection(), active); }
    catch (cause) { fail(cause, active); }
    finally { finish(active); }
  }
  /** 丢弃当前待处理的创作运行提案并通知外部清除选区。 */
  async function discard() {
    if (busy) return;
    setError("");
    try { await save(undefined); onClearSelection?.(); } catch { setError(t("creative.storageError")); }
  }
  /** 校验基线未变后将已审稿的提案合并写回手稿节点正文并记录恢复快照。 */
  async function apply() {
    if (!run || stale || !reviewed || !candidate.trim() || busy || accepted) return;
    setBusy("save");
    try {
      const current = useManuscriptStore.getState().nodes.find((item) => item.id === node.id);
      const savedRun = current?.[runKey];
      if (!current || savedRun?.id !== run.id || isSelectionRun(savedRun) !== localRevision || current.content !== run.baselineContent || current.status !== run.baselineStatus || creativeCandidate(savedRun) !== candidate) return;
      if (run.selection && (run.selectedRevision === undefined || !selectionMatchesBaseline(run.selection, run.baselineContent))) throw new Error(passageText.invalid);
      const content = run.selection && run.selectedRevision !== undefined ? mergeSelection(run.selection, run.selectedRevision) : run.passages ? mergePassages(run.baselineContent, run.passages) : creativeCandidateToDocument(run.baselineContent, candidate);
      if ((run.selection || run.passages) && entryContentToMarkdown(content).trim() !== candidate) throw new Error(passageText.invalid);
      // The accepted body and recovery record are one persisted node update.
      const status = localRevision ? node.status : run.revision ? "revised" : run.draft ? "draft" : node.status;
      useManuscriptStore.getState().updateNode(node.id, { content, status, [runKey]: { ...run, acceptedContent: content, acceptedStatus: status, acceptedAt: new Date().toISOString() } });
      await waitForManuscriptStateWrites();
    } catch (cause) { fail(cause); }
    finally { setBusy(null); }
  }
  /** 撤销已采纳的创作提案，将节点正文与状态回退到运行前基线。 */
  async function undoAccepted() {
    if (!run || !canRestore || busy) return;
    setBusy("save");
    try {
      useManuscriptStore.getState().updateNode(node.id, { content: run.baselineContent, status: run.baselineStatus, [runKey]: undefined });
      await waitForManuscriptStateWrites();
      onClearSelection?.();
    } catch { setError(t("creative.storageError")); }
    finally { setBusy(null); }
  }
  const steps = [{ key: "plan", done: Boolean(run?.plan) }, { key: "draft", done: Boolean(candidate) }, { key: "audit", done: reviewed }, { key: "accept", done: accepted }].filter((step) => !localRevision || step.key !== "plan");

  const connectionControls = (<details className="creative-connection" style={localRevision ? { marginTop: ".9rem" } : undefined} open={connectionOpen} onToggle={(event) => setConnectionOpen(event.currentTarget.open)}>
      <summary><span>{t("creative.connection")}</span><ChevronDown size={13} /></summary>
      <label className="creative-field">{t("creative.endpoint")}<input disabled={Boolean(busy)} value={endpoint} onChange={(event) => setEndpoint(event.target.value)} placeholder="http://localhost:11434/v1/chat/completions" className="ws-input mt-2 block w-full resize-y rounded-lg px-3 py-2 text-xs font-normal leading-5" /></label>
      <p className="creative-note">{t("creative.endpointHint")}</p>
      {requestEndpoint ? <p className="creative-note">{t("creative.requestEndpoint", { endpoint: requestEndpoint })}</p> : null}
      <label className="creative-field">{t("creative.model")}<input disabled={Boolean(busy)} value={model} onChange={(event) => setModel(event.target.value)} placeholder="model-name" className="ws-input mt-2 block w-full resize-y rounded-lg px-3 py-2 text-xs font-normal leading-5" /></label>
      <label className="creative-field">{t("creative.apiKey")}<input disabled={Boolean(busy)} type="password" autoComplete="off" value={apiKey} onChange={(event) => { apiKeyInMemory = event.target.value; setApiKey(event.target.value); }} className="ws-input mt-2 block w-full resize-y rounded-lg px-3 py-2 text-xs font-normal leading-5" /></label>
      <p className="creative-note">{t("creative.keyNote")}</p>
    </details>);

  return <section id="creative-flow" tabIndex={-1} className="creative-flow" aria-label={localRevision ? passageText.localTitle : passageText.chapterTitle} aria-busy={Boolean(busy)}>
    <p className="creative-note">{localRevision ? passageText.textScope : passageText.chapterScope}</p>
    {!localRevision ? <><p className="creative-description">{t("creative.description")}</p><ol className="creative-steps" aria-label={t("creative.progress")}>{steps.map((step, index) => <li key={step.key} data-done={step.done} aria-current={busy === step.key || (busy === "revision" && step.key === "draft") ? "step" : undefined}><span>{step.done ? <Check size={12} /> : index + 1}</span>{t("creative.step." + step.key)}</li>)}</ol></> : null}
    {!localRevision ? connectionControls : null}
    {!run ? <>
      {textSelection ? <details className="creative-fold"><summary>{passageText.excerpt}</summary><pre>{textSelection.text}</pre></details> : null}
      {selectionChanged ? <p role="alert" className="creative-notice creative-warning">{passageText.changed}</p> : null}
      <label className="creative-field creative-direction">{textSelection ? passageText.direction : t("creative.direction")}<textarea onFocus={() => { if (textSelection && endpoint.trim() && model.trim()) setConnectionOpen(false); }} value={guidance} onChange={(event) => setGuidance(event.target.value)} maxLength={4000} rows={3} placeholder={textSelection ? passageText.placeholder : t("creative.directionPlaceholder")} className="ws-input mt-2 block w-full resize-y rounded-lg px-3 py-2 text-xs font-normal leading-5" /></label>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {textSelection ? <button type="button" disabled={Boolean(busy) || selectionChanged || !guidance.trim()} onClick={() => void reviseSelection()} className="ws-button-primary inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"><Sparkles size={13} />{passageText.revise}</button> : <>
          <button type="button" disabled={Boolean(busy)} onClick={() => void runPipeline()} className="ws-button-primary inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"><Sparkles size={13} />{t("creative.generate")}</button><button type="button" disabled={Boolean(busy) || !entryContentToMarkdown(node.content).trim()} onClick={() => void auditExisting()} className={buttonClass}><FileCheck2 size={13} />{t("creative.auditCurrent")}</button>
        </>}
      </div>
    </> : null}
    {busy ? <div role="status" className="creative-status"><span>{t(`creative.stage.${busy}`)}</span>{busy !== "save" ? <button type="button" onClick={() => controller.current?.abort()}><Square size={11} />{t("creative.stop")}</button> : null}</div> : null}
    {error ? <p role="alert" className="creative-notice creative-error">{error}</p> : null}
    {run ? <div className="creative-result">
      {differentSelection ? <p className="creative-notice creative-warning">{passageText.pending}</p> : null}
      <div className="creative-result-title"><h3>{localRevision ? passageText.localResult : t("creative.result")}</h3><button type="button" className="disabled:opacity-40" disabled={Boolean(busy)} onClick={() => void discard()}><X size={12} />{t("creative.discard")}</button></div>
      {stale ? <p role="alert" className="creative-notice creative-warning">{t("creative.stale")}</p> : null}
      {accepted ? <div className="creative-notice creative-accepted"><p>{localRevision ? passageText.localAccepted : t("creative.accepted")}</p><button type="button" className="disabled:opacity-40" disabled={Boolean(busy) || !canRestore} onClick={() => void undoAccepted()}><RotateCcw size={12} />{localRevision ? passageText.localUndo : t("creative.restoreOriginal")}</button>{!canRestore ? <p className="creative-note">{t("creative.restoreUnavailable")}</p> : null}</div> : null}
      <details className="creative-fold"><summary>{t("creative.sources", { count: run.context.sources.length })}</summary><ul className="mt-2 space-y-1 text-[var(--text-muted)]">{run.context.sources.map((source) => <li key={`${source.kind}:${source.id}`}><span className="text-[var(--text-faint)]">{t(`creative.source.${source.kind}`)}: </span>{source.title}</li>)}</ul></details>
      {run.guidance ? <p className="creative-note">{localRevision ? passageText.direction : t("creative.direction")}: {run.guidance}</p> : null}
      {run.plan ? <details className="creative-fold"><summary>{t("creative.plan")}</summary><pre>{run.plan}</pre></details> : null}
      {run.selection && run.selectedRevision !== undefined ? <details open className="creative-fold"><summary>{passageText.replacement}</summary><RichTextReadView value={selectionReplacementDocument(run.selection, run.selectedRevision)} compact /><p className="creative-note">{passageText.textScope}</p></details> : null}
      {run.passages && hasCandidate ? <>
        <p className="creative-note">{passageText.scope.replace("{count}", String(run.passages.length))}</p>
        {run.passages.map((passage) => <details key={passage.index} open className="creative-fold"><summary>{passageText.candidate.replace("{number}", String(passage.index + 1))}</summary><RichTextReadView value={importedContentToDocument(passage.markdown)} compact /></details>)}
      </> : null}
      {run.audit !== undefined ? <details open={!localRevision} className="creative-fold creative-audit">
        <summary>{t("creative.audit")}</summary>
        <textarea aria-label={t("creative.audit")} aria-describedby={accepted ? undefined : "creative-audit-hint"} value={run.audit} onChange={(event) => { void save({ ...run, audit: event.target.value }).catch(() => setError(t("creative.storageError"))); }} readOnly={accepted || Boolean(busy)} maxLength={100_000} rows={6} className="ws-input mt-2 block w-full resize-y rounded-lg px-3 py-2 text-xs font-normal leading-5" />
        {!accepted ? <p id="creative-audit-hint" className="creative-note">{t("creative.auditHint")}</p> : null}
      </details> : null}
      {!accepted && !stale && !busy && !hasCandidate ? <button type="button" onClick={() => void ((run.selection || run.passages) ? reviseSelection() : runPipeline())} className={buttonClass}>{(run.selection || run.passages) ? passageText.retry : t(run.plan ? "creative.resumeDraft" : "creative.restart")}</button> : null}
      {hasCandidate ? <>
        <details className="creative-fold"><summary>{t("creative.original")}</summary><pre>{run.selection ? selectedText(run.selection) : entryContentToMarkdown(run.baselineContent)}</pre></details>
        {!localRevision ? <label className="creative-field creative-candidate">{t("creative.candidate")}<textarea value={candidate} onChange={(event) => { void save({ ...run, candidate: event.target.value }).catch(() => setError(t("creative.storageError"))); }} readOnly={accepted || Boolean(busy)} maxLength={MAX_CREATIVE_PROSE_CHARS} rows={8} className="ws-input mt-2 block w-full resize-y rounded-lg px-3 py-2 text-xs font-normal leading-5" /></label> : null}
        {!accepted ? <>
          {!reviewed ? <p className="creative-note">{t("creative.reviewRequired")}</p> : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">{!reviewed ? <button type="button" disabled={stale || Boolean(busy) || !candidate.trim()} onClick={() => void retryAudit()} className={buttonClass}><FileCheck2 size={13} />{t("creative.retryAudit")}</button> : <button type="button" disabled={stale || Boolean(busy) || !run.audit?.trim()} onClick={() => void revise()} className={buttonClass}><RotateCcw size={13} />{localRevision ? passageText.localRevise : t("creative.revise")}</button>}<button type="button" disabled={stale || Boolean(busy) || !reviewed} onClick={() => void apply()} className="ws-button-primary inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"><Check size={13} />{localRevision ? passageText.localApply : t("creative.apply")}</button></div>
          <p className="creative-note">{localRevision ? passageText.localNote : t("creative.applyNote")}</p>
        </> : null}
      </> : null}
    </div> : null}
    {localRevision ? connectionControls : null}
  </section>;
}
