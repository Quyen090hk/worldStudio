import { useCallback, useEffect, useRef } from "react";

import { useI18n } from "../../../shared/i18n";
import { AdvancedEditorSurface } from "../../entries/components/AdvancedEditorSurface";
import type { ReferenceEntry } from "../../entries/components/EntryReferenceMenu";
import type { ManuscriptNode } from "../types";

import { captureManuscriptSelection, type ManuscriptTextSelection } from "../manuscriptTextSelection";
import { passageLabels } from "../passageLabels";

type Props = { node: ManuscriptNode; onChange: (content: string) => void; referenceEntries: ReferenceEntry[]; onAiAssist: (selection: ManuscriptTextSelection) => void };

/** 正文变更提交到 store 前的合并等待时间（毫秒）。 */
const PASSAGE_COMMIT_DELAY_MS = 400;

/**
 * 封装手稿节点正文编辑器，支持条目引用与划词 AI 辅助触发。
 * 正文变更先在本地合并，停顿后再提交到 store；失焦、页面隐藏、切换章节或卸载时立即提交，
 * 避免长篇书稿在每次按键时都触发整份 store 的更新与持久化。
 */
export function ManuscriptPassageEditor({ node, onChange, referenceEntries, onAiAssist }: Props) {
  const { locale, t } = useI18n();
  const pendingRef = useRef<string | null>(null);
  const timerRef = useRef(0);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  });

  /** 立即提交挂起的正文变更。 */
  const flush = useCallback(() => {
    window.clearTimeout(timerRef.current);
    const pending = pendingRef.current;
    if (pending === null) return;
    pendingRef.current = null;
    onChangeRef.current(pending);
  }, []);

  /** 记录最新正文并在停顿后提交。 */
  const handleChange = useCallback((content: string) => {
    pendingRef.current = content;
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flush, PASSAGE_COMMIT_DELAY_MS);
  }, [flush]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      // The closure in onChangeRef still targets this node, so switching chapters saves correctly.
      flush();
    };
  }, [flush]);

  return <div className="contents" onBlur={flush}>
    <AdvancedEditorSurface entryId={node.id} value={node.content} onChange={handleChange} referenceEntries={referenceEntries} placeholder={t("manuscript.editorPlaceholder")} aiAssistLabel={passageLabels[locale].assist} onAiAssist={(editor) => {
      const baseline = pendingRef.current ?? node.content;
      flush();
      const selection = captureManuscriptSelection(editor, { ...node, content: baseline });
      if (selection) onAiAssist(selection);
    }} />
  </div>;
}
