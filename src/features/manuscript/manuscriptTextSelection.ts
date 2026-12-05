import type { Editor } from "@tiptap/react";
import { createEntryDocument } from "../entries/utils/entryDocument";
import type { ManuscriptNode } from "./types";

export type ManuscriptTextSelection = {
  nodeId: string;
  baseline: string;
  from: number;
  to: number;
  content: string;
  text: string;
  editor: Editor;
};

/** 捕获编辑器当前有效选区及节点基线快照，选区为空或非正文时返回 null。 */
export function captureManuscriptSelection(editor: Editor, node: ManuscriptNode): ManuscriptTextSelection | null {
  if (editor.isDestroyed) return null;
  // Native keyboard/touch selection can arrive before ProseMirror's observer.
  const native = editor.view.dom.ownerDocument.getSelection();
  if (native?.rangeCount) {
    const range = native.getRangeAt(0);
    if (editor.view.dom.contains(range.startContainer) && editor.view.dom.contains(range.endContainer)) {
      const from = editor.view.posAtDOM(range.startContainer, range.startOffset);
      const to = editor.view.posAtDOM(range.endContainer, range.endOffset);
      if (from === to) return null;
      if (editor.state.selection.from !== from || editor.state.selection.to !== to) editor.commands.setTextSelection({ from, to });
    }
  }
  if (editor.state.selection.empty) return null;
  const { from, to } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, "\n\n", "");
  if (!text.trim()) return null;
  return { nodeId: node.id, baseline: node.content, from, to, text, content: createEntryDocument(editor.getJSON()), editor };
}
