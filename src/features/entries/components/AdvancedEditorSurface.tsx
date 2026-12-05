import { lazy, Suspense, useState } from "react";

import { useI18n } from "../../../shared/i18n";
import { EditorLoading } from "../../../shared/components/WorkspaceLoading";
import { EditorRecoveryBoundary } from "./EditorRecoveryBoundary";
import { RecoveryContentEditor } from "./RecoveryContentEditor";
import type { ReferenceEntry } from "./EntryReferenceMenu";
import type { EntryType } from "../types";
import type { Editor } from "@tiptap/react";

type AdvancedEditorSurfaceProps = {
  entryId: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  referenceEntries: ReferenceEntry[];
  entryType?: EntryType;
  onAiAssist?: (editor: Editor) => void;
  aiAssistLabel?: string;
};

/** 创建延迟加载富文本编辑器的 React.lazy 包装组件 */
function createLazyEditor() {
  return lazy(() =>
    import("./RichTextEditor").then((module) => ({
      default: module.RichTextEditor,
    })),
  );
}

// Each wrapper owns a separate React.lazy promise. Moving to the next wrapper
// is what makes retry genuine instead of replaying React's cached rejection.
const lazyEditorAttempts = Array.from({ length: 6 }, createLazyEditor);

/** 高级富文本编辑器容器组件，提供懒加载、错误恢复边界与重试能力 */
export function AdvancedEditorSurface({
  entryId,
  value,
  onChange,
  placeholder,
  referenceEntries,
  entryType,
  onAiAssist,
  aiAssistLabel,
}: AdvancedEditorSurfaceProps) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const LazyEditor = lazyEditorAttempts[Math.min(attempt, lazyEditorAttempts.length - 1)];

  /** 切换到下一个懒加载尝试槽位以重新触发模块导入 */
  function retry() {
    // React.lazy retains a rejected promise. A new component type is required
    // for a real second import attempt after the dev server or network recovers.
    setAttempt((current) => Math.min(current + 1, lazyEditorAttempts.length - 1));
  }

  return (
    <EditorRecoveryBoundary
      key={`${entryId}:${attempt}`}
      resetKey={`${entryId}:${attempt}`}
      fallback={(error) => (
        <RecoveryContentEditor
          value={value}
          onChange={onChange}
          onRetry={retry}
          failure={error}
        />
      )}
    >
      <Suspense
        fallback={
          <EditorLoading message={t("editor.loading")} />
        }
      >
        <LazyEditor
          value={value}
          onChange={onChange}
          editable
          placeholder={placeholder}
          referenceEntries={referenceEntries}
          entryType={entryType}
          onAiAssist={onAiAssist}
          aiAssistLabel={aiAssistLabel}
        />
      </Suspense>
    </EditorRecoveryBoundary>
  );
}
