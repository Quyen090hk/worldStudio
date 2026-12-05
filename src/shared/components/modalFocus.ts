const scrollLocks = new Set<symbol>();
let previousOverflow = "";

/** 锁定页面 body 滚动并返回对应的解锁函数，支持多弹窗并发锁计数。 */
export function lockBodyScroll() {
  const token = Symbol("modal-scroll-lock");
  if (!scrollLocks.size) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  scrollLocks.add(token);
  return () => {
    if (!scrollLocks.delete(token)) return;
    if (!scrollLocks.size) document.body.style.overflow = previousOverflow;
  };
}

/** 获取当前页面中所有可见的模态对话框元素列表。 */
function openModals() {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
    .filter((element) => element.getClientRects().length > 0);
}

/** 判断当前是否存在已打开的模态对话框。 */
export function hasOpenModal() {
  return openModals().length > 0;
}

/** 判断指定元素是否为当前栈顶的模态对话框。 */
export function isTopmostModal(element: HTMLElement | null) {
  return element !== null && openModals().at(-1) === element;
}

/** 将 Tab / Shift+Tab 键盘焦点循环限制在当前最顶层的模态对话框内部。 */
export function trapModalFocus(event: KeyboardEvent, element: HTMLElement | null) {
  if (event.key !== "Tab" || event.defaultPrevented || !element || !isTopmostModal(element)) return;
  const focusable = Array.from(element.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  )).filter((node) => node.getClientRects().length > 0 && !node.closest("[inert]"));
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
