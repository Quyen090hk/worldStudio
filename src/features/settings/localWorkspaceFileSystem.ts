/** 检查、同步与恢复共用的本地文件系统最大文本字节数限制。 */
export const MAX_LOCAL_TEXT_BYTES = 10 * 1024 * 1024;

/** 校验本地相对路径安全性并返回路径分段数组。 */
export function validateLocalPath(path: string) {
  const segments = path.split("/");
  if (!path || segments.some((part) => !part || part === "." || part === ".." || /[\\:]/u.test(part) || [...part].some((character) => character.charCodeAt(0) < 32))) {
    throw new Error("invalid-local-path");
  }
  return segments;
}

/** 判断异常是否为文件或目录不存在错误。 */
function missing(error: unknown) {
  return error instanceof DOMException && error.name === "NotFoundError";
}

/** 解析路径并返回父目录句柄与末级文件名，按需创建缺失的中间目录。 */
async function parentFor(root: FileSystemDirectoryHandle, path: string, create: boolean) {
  const segments = validateLocalPath(path);
  const name = segments.pop()!;
  let directory = root;
  for (const segment of segments) directory = await directory.getDirectoryHandle(segment, { create });
  return { directory, name };
}

/** 读取本地文本文件内容，文件不存在时返回 null，超出大小限制时抛出异常。 */
export async function readLocalText(root: FileSystemDirectoryHandle, path: string, maxBytes = MAX_LOCAL_TEXT_BYTES) {
  try {
    const { directory, name } = await parentFor(root, path, false);
    const file = await (await directory.getFileHandle(name)).getFile();
    if (file.size > maxBytes) throw new Error("local-file-too-large");
    return await file.text();
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

/** 原子写入本地文本文件，写入失败或校验不通过时中止临时流而不提交半成品数据。 */
export async function writeLocalText(root: FileSystemDirectoryHandle, path: string, content: string, options?: { expected: string | null; validate?: () => Promise<void> }) {
  if (options && await readLocalText(root, path) !== options.expected) throw new Error("local-file-changed");
  const { directory, name } = await parentFor(root, path, true);
  const handle = await directory.getFileHandle(name, { create: true });
  const stream = await handle.createWritable({ mode: "exclusive" } as FileSystemCreateWritableOptions);
  try {
    await stream.write(content);
    if (options) {
      await options.validate?.();
      const current = await readLocalText(root, path);
      // Creating a new file may expose an empty placeholder before its stream closes.
      if (current !== options.expected && !(options.expected === null && current === "")) throw new Error("local-file-changed");
    }
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => undefined);
    if (options?.expected === null && await readLocalText(root, path).catch(() => null) === "") {
      await removeLocalFile(root, path).catch(() => undefined);
    }
    throw error;
  }
}

/** 删除指定路径的本地文件，文件本就不存在时静默忽略。 */
export async function removeLocalFile(root: FileSystemDirectoryHandle, path: string) {
  try {
    const { directory, name } = await parentFor(root, path, false);
    await directory.removeEntry(name);
  } catch (error) {
    if (!missing(error)) throw error;
  }
}

/** 列出指定本地子目录下的全部直接文件名，目录不存在时返回空数组。 */
export async function listLocalFiles(root: FileSystemDirectoryHandle, path: string) {
  let directory = root;
  try {
    for (const segment of validateLocalPath(path)) directory = await directory.getDirectoryHandle(segment);
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
  const names: string[] = [];
  const iterable = directory as unknown as { entries(): AsyncIterableIterator<[string, FileSystemHandle]> };
  for await (const [name, handle] of iterable.entries()) if (handle.kind === "file") names.push(name);
  return names;
}
