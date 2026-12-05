type MemoryFile = { kind: "file"; name: string; content: string };
type Tree = { kind: "directory"; name: string; children: Map<string, Tree | MemoryFile> };
type MemoryState = { writes: string[]; aborted: string[]; failOnce: string | null; beforeWrite?: (path: string) => void | Promise<void>; permission: PermissionState };

/** 用于测试的内存目录实现，可作为浏览器 File System Access API 的原子且可注入故障的替代品。 */
export class MemoryDirectory {
  readonly kind = "directory";
  readonly state: MemoryState;
  readonly tree: Tree;
  readonly name: string;
  readonly path: string;
  constructor(name = "workspace", path = "", state?: MemoryState, tree?: Tree) {
    this.name = name;
    this.path = path;
    this.state = state ?? { writes: [], aborted: [], failOnce: null, permission: "granted" };
    this.tree = tree ?? { kind: "directory", name, children: new Map() };
  }
  /** 返回类型转换为标准 FileSystemDirectoryHandle 的当前目录句柄。 */
  handle() { return this as unknown as FileSystemDirectoryHandle; }
  /** 判断两个内存目录句柄是否指向同一底层目录树节点。 */
  async isSameEntry(other: MemoryDirectory) { return this.tree === other.tree; }
  /** 查询当前模拟的目录访问权限状态。 */
  async queryPermission() { return this.state.permission; }
  /** 模拟请求并将权限状态更新为已授权。 */
  async requestPermission() { this.state.permission = "granted"; return "granted"; }
  /** 获取或按需创建子目录句柄。 */
  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    let child = this.tree.children.get(name);
    if (!child && options?.create) { child = { kind: "directory", name, children: new Map() }; this.tree.children.set(name, child); }
    if (!child) throw new DOMException("Missing directory", "NotFoundError");
    if (child.kind !== "directory") throw new DOMException("File", "TypeMismatchError");
    return new MemoryDirectory(name, this.path + name + "/", this.state, child);
  }
  /** 获取或按需创建文件句柄并支持可中止的原子写入流模拟。 */
  async getFileHandle(name: string, options?: { create?: boolean }) {
    let child = this.tree.children.get(name);
    if (!child && options?.create) { child = { kind: "file", name, content: "" }; this.tree.children.set(name, child); }
    if (!child) throw new DOMException("Missing file", "NotFoundError");
    if (child.kind !== "file") throw new DOMException("Directory", "TypeMismatchError");
    const file = child;
    const state = this.state;
    const path = this.path + name;
    return {
      kind: "file", name,
      getFile: async () => ({ size: new Blob([file.content]).size, text: async () => file.content }),
      createWritable: async () => {
        let pending = "";
        return {
          write: async (value: string) => {
            await state.beforeWrite?.(path);
            if (state.failOnce === path) { state.failOnce = null; throw new Error("Disk full"); }
            pending = value;
          },
          close: async () => { file.content = pending; state.writes.push(path); },
          abort: async () => { state.aborted.push(path); },
        };
      },
    };
  }
  /** 从内存目录中删除指定名称的子项。 */
  async removeEntry(name: string) { if (!this.tree.children.delete(name)) throw new DOMException("Missing", "NotFoundError"); }
  /** 异步迭代当前目录下的所有直接子项。 */
  async *entries() { for (const [name, value] of this.tree.children) yield [name, { kind: value.kind, name }] as const; }
}
