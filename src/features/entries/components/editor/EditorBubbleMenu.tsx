import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { Bold, Code, Highlighter, Italic, Link2, Sparkles, Strikethrough, Underline, Unlink } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../../../shared/i18n";
import { EditorToolbarButton } from "./EditorToolbarButton";

type SelectionToolbarProps = { editor: Editor; onAiAssist?: (editor: Editor) => void; aiAssistLabel?: string };

/** 选区浮动工具栏内部渲染组件，提供行内格式、链接编辑与 AI 辅助入口 */
function EditorSelectionToolbar({ editor, onAiAssist, aiAssistLabel }: SelectionToolbarProps) {
  const { t } = useI18n();
  const [editingLink, setEditingLink] = useState(false);
  const [href, setHref] = useState("");
  /** 将输入框中的链接地址应用到当前选区或移除已有链接 */
  function applyLink() {
    const value = href.trim();
    if (!value) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: /^(https?:\/\/|mailto:|\/)/i.test(value) ? value : `https://${value}` }).run();
    setEditingLink(false);
  }
  /** 构造标准编辑器工具栏图标按钮的便捷渲染函数 */
  const button = (title: string, active: boolean, action: () => void, icon: React.ReactNode) => (
    <EditorToolbarButton title={title} active={active} onClick={action}>{icon}</EditorToolbarButton>
  );
  return <div className="flex flex-wrap items-center gap-0.5 p-1" style={{ maxWidth: "calc(100vw - 24px)" }}>
    {editingLink ? <form className="flex items-center gap-1 p-0.5" onSubmit={(event) => { event.preventDefault(); applyLink(); }}>
      <Link2 size={15} className="ml-2 text-[var(--text-faint)]" />
      <input autoFocus value={href} onChange={(event) => setHref(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setEditingLink(false); editor.commands.focus(); } }} placeholder={t("editor.linkPlaceholder")} aria-label={t("editor.linkAddress")} style={{ width: "min(14rem, 40vw)" }} className="h-8 bg-transparent px-2 text-xs outline-none" />
      <button type="submit" className="h-8 rounded-lg bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent-strong)]">{t("common.apply")}</button>
    </form> : <>
      {button(t("editor.bold"), editor.isActive("bold"), () => editor.chain().focus().toggleBold().run(), <Bold size={16} />)}
      {button(t("editor.italic"), editor.isActive("italic"), () => editor.chain().focus().toggleItalic().run(), <Italic size={16} />)}
      {button(t("editor.underline"), editor.isActive("underline"), () => editor.chain().focus().toggleUnderline().run(), <Underline size={16} />)}
      {button(t("editor.highlight"), editor.isActive("textHighlight"), () => editor.chain().focus().toggleTextHighlight().run(), <Highlighter size={16} />)}
      {button(t("editor.strike"), editor.isActive("strike"), () => editor.chain().focus().toggleStrike().run(), <Strikethrough size={16} />)}
      {button(t("editor.inlineCode"), editor.isActive("code"), () => editor.chain().focus().toggleCode().run(), <Code size={16} />)}
      {button(t("editor.editLink"), editor.isActive("link"), () => { setHref(String(editor.getAttributes("link").href ?? "")); setEditingLink(true); }, <Link2 size={16} />)}
      {editor.isActive("link") ? button(t("editor.removeLink"), false, () => editor.chain().focus().extendMarkRange("link").unsetLink().run(), <Unlink size={16} />) : null}
      {onAiAssist ? <button type="button" title={aiAssistLabel} aria-label={aiAssistLabel} onMouseDown={(event) => event.preventDefault()} onClick={() => onAiAssist(editor)} className="ws-button-secondary flex h-9 items-center gap-2 rounded-xl px-3 text-xs font-semibold" style={{ marginLeft: 4 }}><Sparkles size={15} />AI</button> : null}
    </>}
  </div>;
}

/** 编辑器选中文本时弹出的浮动气泡菜单包装组件 */
export function EditorBubbleMenu({ editor, onAiAssist, aiAssistLabel }: SelectionToolbarProps) {
  return <BubbleMenu editor={editor} updateDelay={120} options={{ placement: "top", offset: 8 }} className="ws-overlay-surface ws-popover-enter"><EditorSelectionToolbar editor={editor} onAiAssist={onAiAssist} aiAssistLabel={aiAssistLabel} /></BubbleMenu>;
}
