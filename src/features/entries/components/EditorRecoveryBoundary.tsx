import { Component, type ErrorInfo, type ReactNode } from "react";

type EditorRecoveryBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode | ((error: Error | null) => ReactNode);
  resetKey?: string;
};

export class EditorRecoveryBoundary extends Component<
  EditorRecoveryBoundaryProps,
  { error: Error | null }
> {
  state = { error: null as Error | null };

  /** 捕获子组件抛出的异常并更新边界错误状态 */
  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  /** 记录富文本编辑器崩溃日志以便降级到恢复模式 */
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Rich text editor failed; using recovery editor", error, info);
  }

  /** 当 resetKey 变化时清除错误状态以允许重新渲染编辑器 */
  componentDidUpdate(previousProps: EditorRecoveryBoundaryProps) {
    if (this.state.error && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  /** 正常时渲染子组件，发生错误时渲染降级恢复界面 */
  render() {
    if (!this.state.error) return this.props.children;
    return typeof this.props.fallback === "function"
      ? this.props.fallback(this.state.error)
      : this.props.fallback;
  }
}
