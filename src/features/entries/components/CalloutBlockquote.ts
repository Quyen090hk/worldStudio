import Blockquote from "@tiptap/extension-blockquote";

export const CalloutBlockquote = Blockquote.extend({
  /** 扩展引用块属性以支持 data-callout 标注类型 */
  addAttributes() {
    return {
      ...this.parent?.(),
      callout: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-callout"),
        renderHTML: (attributes) =>
          attributes.callout ? { "data-callout": attributes.callout } : {},
      },
    };
  },
});
