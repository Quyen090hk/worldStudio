import { Node, ReactNodeViewRenderer, mergeAttributes } from "@tiptap/react";
import { AssetImageNodeView } from "./AssetImageNodeView";

export const AssetImage = Node.create({
  name: "assetImage",
  group: "block",
  atom: true,
  draggable: true,
  /** 定义资产图片节点的自定义属性（assetId、title、alt）及其 HTML 解析/序列化规则 */
  addAttributes() {
    return {
      assetId: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-asset-id") ?? "",
        renderHTML: (attributes) => ({ "data-asset-id": attributes.assetId }),
      },
      title: { default: "" },
      alt: { default: "" },
    };
  },
  /** 定义从 HTML 解析资产图片节点的匹配选择器 */
  parseHTML() {
    return [{ tag: "figure[data-asset-image]" }];
  },
  /** 将资产图片节点序列化为 figure 与可选 figcaption 的 HTML 结构 */
  renderHTML({ HTMLAttributes }) {
    const title = String(HTMLAttributes.title ?? "");
    return [
      "figure",
      mergeAttributes(HTMLAttributes, { "data-asset-image": "true" }),
      ...(title ? [["figcaption", {}, title]] : []),
    ];
  },
  /** 注册资产图片节点的 React NodeView 渲染器 */
  addNodeView() {
    return ReactNodeViewRenderer(AssetImageNodeView);
  },
});
