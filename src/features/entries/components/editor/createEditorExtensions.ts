import Link from "@tiptap/extension-link";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";

import { AssetImage } from "../AssetImageExtension";
import { CalloutBlockquote } from "../CalloutBlockquote";
import { ImmersiveFocusExtension } from "../ImmersiveFocusExtension";
import { MissingReferenceExtension } from "../MissingReferenceExtension";
import { SearchHighlightExtension } from "../SearchHighlightExtension";
import { TextHighlight } from "../TextHighlightExtension";
import { WorldbuildingBlock } from "../WorldbuildingBlock";

type EditorExtensionOptions = {
  placeholder: string;
  taskCompletedLabel: string;
  taskPendingLabel: string;
};

/**
 * 文档 schema 集中在单一稳定模块中，避免 UI 重构意外改变既有条目可加载的节点类型；
 * 创建并配置富文本编辑器的全部 Tiptap 扩展列表。
 */
export function createEditorExtensions({
  placeholder,
  taskCompletedLabel,
  taskPendingLabel,
}: EditorExtensionOptions) {
  return [
    StarterKit.configure({ blockquote: false, link: false }),
    CalloutBlockquote,
    Placeholder.configure({ placeholder }),
    Link.configure({ openOnClick: false, autolink: true }),
    AssetImage,
    TextHighlight,
    MissingReferenceExtension,
    SearchHighlightExtension,
    ImmersiveFocusExtension,
    WorldbuildingBlock,
    TaskList,
    TaskItem.configure({
      nested: true,
      a11y: {
        checkboxLabel: (_node, checked) =>
          checked ? taskCompletedLabel : taskPendingLabel,
      },
    }),
    TableKit.configure({
      table: { resizable: true, lastColumnResizable: false },
    }),
  ];
}
