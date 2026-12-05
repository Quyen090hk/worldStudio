import { Extension } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

type SearchHighlightMeta = {
  matches: Array<{ from: number; to: number }>;
  activeIndex: number;
};

const searchHighlightKey = new PluginKey<DecorationSet>("documentSearchHighlights");

export const SearchHighlightExtension = Extension.create({
  name: "documentSearchHighlights",
  /** 注册设置文档搜索高亮匹配项与当前激活索引的编辑器命令 */
  addCommands() {
    return {
      setSearchHighlights:
        (matches, activeIndex) =>
        ({ state, dispatch }) => {
          dispatch?.(state.tr.setMeta(searchHighlightKey, { matches, activeIndex }));
          return true;
        },
    };
  },
  /** 注册维护文档搜索高亮装饰集合的 ProseMirror 插件 */
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: searchHighlightKey,
        state: {
          init: () => DecorationSet.empty,
          /** 根据事务元信息重建高亮装饰，或随文档变更映射既有高亮位置 */
          apply(transaction, previous) {
            const value = transaction.getMeta(searchHighlightKey) as
              | SearchHighlightMeta
              | undefined;
            if (!value) return previous.map(transaction.mapping, transaction.doc);
            return DecorationSet.create(
              transaction.doc,
              value.matches.map((match, index) =>
                Decoration.inline(match.from, match.to, {
                  class:
                    index === value.activeIndex
                      ? "document-search-match document-search-match-active"
                      : "document-search-match",
                }),
              ),
            );
          },
        },
        props: {
          /** 返回当前编辑器状态下的搜索高亮装饰集合 */
          decorations(state) {
            return searchHighlightKey.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    documentSearchHighlights: {
      setSearchHighlights: (
        matches: Array<{ from: number; to: number }>,
        activeIndex: number,
      ) => ReturnType;
    };
  }
}
