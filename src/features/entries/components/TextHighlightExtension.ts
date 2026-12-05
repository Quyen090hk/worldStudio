import { Mark, mergeAttributes } from "@tiptap/react";

export const TextHighlight = Mark.create({
  name: "textHighlight",
  /** 定义从 mark 或带 data-text-highlight 属性的 span 解析高亮标记的规则 */
  parseHTML() {
    return [{ tag: "mark" }, { tag: "span[data-text-highlight]" }];
  },
  /** 将文本高亮标记渲染为带标记属性的 mark 标签 */
  renderHTML({ HTMLAttributes }) {
    return ["mark", mergeAttributes(HTMLAttributes, { "data-text-highlight": "true" }), 0];
  },
  /** 注册切换文本高亮标记的编辑器命令 */
  addCommands() {
    return {
      toggleTextHighlight:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    };
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    textHighlight: { toggleTextHighlight: () => ReturnType };
  }
}
