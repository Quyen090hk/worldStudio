import { Extension } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const ImmersiveFocusExtension = Extension.create({
  name: "immersiveWritingFocus",
  /** 注册沉浸式写作聚焦插件，高亮当前段落并弱化其余顶层节点 */
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("immersiveWritingFocus"),
        props: {
          /** 根据光标所在顶层块位置生成激活与淡化样式装饰 */
          decorations(state) {
            if (!state.selection.empty) return DecorationSet.empty;
            const activePosition = state.selection.$from.before(1);
            const decorations: Decoration[] = [];
            state.doc.forEach((node, position) => {
              decorations.push(
                Decoration.node(position, position + node.nodeSize, {
                  class:
                    position === activePosition
                      ? "writing-focus-active"
                      : "writing-focus-muted",
                }),
              );
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});
