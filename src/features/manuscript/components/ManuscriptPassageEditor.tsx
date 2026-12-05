import { useI18n } from "../../../shared/i18n";
import { AdvancedEditorSurface } from "../../entries/components/AdvancedEditorSurface";
import type { ReferenceEntry } from "../../entries/components/EntryReferenceMenu";
import type { ManuscriptNode } from "../types";

import { captureManuscriptSelection, type ManuscriptTextSelection } from "../manuscriptTextSelection";
import { passageLabels } from "../passageLabels";

type Props = { node: ManuscriptNode; onChange: (content: string) => void; referenceEntries: ReferenceEntry[]; onAiAssist: (selection: ManuscriptTextSelection) => void };

/** 封装手稿节点正文编辑器，支持条目引用与划词 AI 辅助触发。 */
export function ManuscriptPassageEditor({ node, onChange, referenceEntries, onAiAssist }: Props) {
  const { locale, t } = useI18n();
  return <AdvancedEditorSurface entryId={node.id} value={node.content} onChange={onChange} referenceEntries={referenceEntries} placeholder={t("manuscript.editorPlaceholder")} aiAssistLabel={passageLabels[locale].assist} onAiAssist={(editor) => {
    const selection = captureManuscriptSelection(editor, node);
    if (selection) onAiAssist(selection);
  }} />;
}
