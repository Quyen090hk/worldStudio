let transitions = 0;
let transitionQueue: Promise<unknown> = Promise.resolve();
/** 检查当前是否正处于世界工作区切换过渡中。 */
export function isWorldWorkspaceTransitioning() { return transitions > 0; }
/** 串行化在世界快照保存前必须完成的数据变更操作。 */
export function withWorldWorkspaceOperation<T>(operation: () => Promise<T>) {
  const pending = transitionQueue.then(operation);
  transitionQueue = pending.catch(() => undefined);
  return pending;
}
/** 在过渡计数保护下串行执行世界工作区切换操作。 */
export async function withWorldWorkspaceTransition<T>(operation: () => Promise<T>) {
  transitions += 1;
  // A rejected operation must not prevent the next requested world from opening.
  const pending = withWorldWorkspaceOperation(operation);
  try { return await pending; } finally { transitions -= 1; }
}
