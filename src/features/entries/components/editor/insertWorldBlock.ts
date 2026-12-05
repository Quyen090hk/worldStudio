import type { Editor } from "@tiptap/react";
import type { WorldBlockKind } from "../WorldbuildingBlock";

/** 在当前编辑器选区位置插入指定类型与提示语的世界观结构块 */
export function insertWorldBlock(
  editor: Editor,
  kind: WorldBlockKind,
  label: string,
  prompt: string,
) {
  editor
    .chain()
    .focus()
    .insertContent({
      type: "worldBlock",
      attrs: { kind, label, prompt },
      content: [{ type: "paragraph" }],
    })
    .run();
}
