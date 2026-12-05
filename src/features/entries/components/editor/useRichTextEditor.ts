import { useEditor, type Editor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";

import { createEntryDocument, entryContentToEditorInput, measureEntryDocument, structuredClipboardTextToDocument, type EntryDocumentNode } from "../../utils/entryDocument";
import { createEditorExtensions } from "./createEditorExtensions";

/** 转义纯文本中的 HTML 特殊字符以避免注入标签 */
function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

/** 将条目存储内容转换为 Tiptap 编辑器可初始化的 JSON 文档或 HTML 字符串 */
function normalizeContent(value: string) {
  const document = entryContentToEditorInput(value);
  if (typeof document !== "string") return document;
  const trimmed = document.trim();
  if (!trimmed || trimmed.startsWith("<")) return trimmed;
  return trimmed.split(/\n{2,}/).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("");
}

/** 封装 Tiptap 富文本编辑器实例、结构化纯文本粘贴、文档上限保护与外部受控同步 */
export function useRichTextEditor({ value, onChange, editable, placeholder, taskCompletedLabel, taskPendingLabel }: { value: string; onChange?: (value: string) => void; editable: boolean; placeholder: string; taskCompletedLabel: string; taskPendingLabel: string }) {
  const [limitBlocked, setLimitBlocked] = useState(false);
  const editorRef = useRef<Editor | null>(null);
  const lastAcceptedRef = useRef<EntryDocumentNode | null>(null);
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: createEditorExtensions({ placeholder, taskCompletedLabel, taskPendingLabel }),
    content: normalizeContent(value),
    /** 初始化记录最近一次通过体积校验的文档快照 */
    onCreate({ editor: instance }) { lastAcceptedRef.current = instance.getJSON(); },
    editorProps: {
      attributes: { class: "min-h-[360px] max-w-none outline-none text-base leading-8 text-[var(--text)]" },
      /** 拦截纯文本粘贴并尝试解析为结构化世界观文档块插入 */
      handlePaste(_view, event) {
        const clipboard = event.clipboardData;
        if (!clipboard || clipboard.getData("text/html").trim()) return false;
        const document = structuredClipboardTextToDocument(clipboard.getData("text/plain"));
        const active = editorRef.current;
        if (!document || !active || active.isDestroyed) return false;
        event.preventDefault();
        active.commands.insertContent(document.content ?? []);
        return true;
      },
    },
    /** 文档变更时校验文档上限，超限则回滚至上次安全快照，否则触发 onChange */
    onUpdate({ editor: instance }) {
      if (instance.isDestroyed) return;
      const document = instance.getJSON();
      if (!measureEntryDocument(document).withinLimits) {
        setLimitBlocked(true);
        if (lastAcceptedRef.current) instance.commands.setContent(lastAcceptedRef.current, { emitUpdate: false });
        return;
      }
      lastAcceptedRef.current = document;
      setLimitBlocked(false);
      onChange?.(createEntryDocument(document));
    },
  });

  useEffect(() => {
    editorRef.current = editor && !editor.isDestroyed ? editor : null;
    return () => { if (editorRef.current === editor) editorRef.current = null; };
  }, [editor]);

  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || editor.isFocused) return;
    const current = createEntryDocument(editor.getJSON());
    if (value && current !== value) {
      editor.commands.setContent(normalizeContent(value), { emitUpdate: false });
      lastAcceptedRef.current = editor.getJSON();
    } else if (!value && editor.getHTML() !== "<p></p>") {
      editor.commands.clearContent(false);
      lastAcceptedRef.current = editor.getJSON();
    }
  }, [editor, value]);

  return { editor, limitBlocked };
}
