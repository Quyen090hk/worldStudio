import { useLocation } from "react-router-dom";

/** 工作区路由懒加载占位骨架屏，根据当前路由类型展示对应结构布局。 */
export function WorkspaceLoading({ message }: { message: string }) {
  const { pathname } = useLocation();
  const tool = ["/map", "/graph", "/timeline", "/canvas"].includes(pathname);
  const writing = pathname === "/manuscript" || pathname.startsWith("/entries/");
  return (
    <div className="ws-workspace-loading" data-workspace-loading role="status" aria-live="polite" aria-busy="true">
      <span className="ws-loading-track" aria-hidden="true"><span /></span>
      <span className="sr-only">{message}</span>
      <div aria-hidden="true" className="ws-loading-heading">
        <i className="ws-skeleton ws-skeleton-title" />
        <i className="ws-skeleton ws-skeleton-caption" />
      </div>
      <div aria-hidden="true" className={`ws-loading-body ${tool ? "ws-loading-body-tool" : writing ? "ws-loading-body-writing" : "ws-loading-body-list"}`}>
        {tool ? <div className="ws-loading-tool-grid" /> : writing ? <>
          <div className="ws-loading-outline">{[1, 2, 3, 4].map((row) => <i key={row} className="ws-skeleton" />)}</div>
          <div className="ws-loading-paper"><i className="ws-skeleton ws-skeleton-title" />{[1, 2, 3, 4, 5].map((row) => <i key={row} className="ws-skeleton" />)}</div>
        </> : [1, 2, 3, 4, 5].map((row) => <div key={row} className="ws-loading-row"><i className="ws-skeleton" /><i className="ws-skeleton" /><i className="ws-skeleton" /></div>)}
      </div>
    </div>
  );
}

/** 富文本编辑器异步加载时的纸张骨架占位组件。 */
export function EditorLoading({ message }: { message: string }) {
  return (
    <div className="ws-workspace-loading mx-auto w-full max-w-5xl" role="status" aria-busy="true" aria-label={message}>
      <div className="ws-loading-body ws-loading-paper" aria-hidden="true">
        <i className="ws-skeleton ws-skeleton-title" />
        {[1, 2, 3, 4, 5].map((row) => <i key={row} className="ws-skeleton" />)}
      </div>
    </div>
  );
}
