import { Node } from "@tiptap/core";

import { duplicateActiveWorldBlock, moveActiveWorldBlock } from "./editor/worldBlockOperations";

export type WorldBlockKind =
  | "canon"
  | "voice"
  | "sensory"
  | "causality"
  | "mystery"
  | "faction"
  | "artifact"
  | "culture";

export const WorldbuildingBlock = Node.create({
  name: "worldBlock",
  group: "block",
  content: "block+",
  defining: true,

  /** 注册世界观块上下移动与复制的快捷键 */
  addKeyboardShortcuts() {
    return {
      "Alt-Shift-ArrowUp": () => moveActiveWorldBlock(this.editor, -1),
      "Alt-Shift-ArrowDown": () => moveActiveWorldBlock(this.editor, 1),
      "Alt-Shift-d": () => duplicateActiveWorldBlock(this.editor),
    };
  },

  /** 定义世界观块的类型、标签与引导提示属性及 HTML 序列化规则 */
  addAttributes() {
    return {
      kind: {
        default: "canon",
        parseHTML: (element) => element.getAttribute("data-world-block") ?? "canon",
        renderHTML: (attributes) => ({ "data-world-block": attributes.kind }),
      },
      label: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-world-block-label") ?? "",
        renderHTML: (attributes) => attributes.label
          ? { "data-world-block-label": attributes.label }
          : {},
      },
      prompt: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-world-block-prompt") ?? "",
        renderHTML: (attributes) => attributes.prompt
          ? { "data-world-block-prompt": attributes.prompt }
          : {},
      },
    };
  },

  /** 定义从 HTML 解析世界观块节点的选择器 */
  parseHTML() {
    return [{ tag: "section[data-world-block]" }];
  },

  /** 将世界观块渲染为带属性与内部内容的 section 容器 */
  renderHTML({ HTMLAttributes }) {
    return ["section", HTMLAttributes, 0];
  },
});
