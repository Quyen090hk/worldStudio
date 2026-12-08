const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

/** 将用户选择的本地图片文件校验并等比压缩为轻量级预览图 Data URL，适配 IndexedDB 存储。 */
export async function compressImageFileToDataUrl(file: File, maxWidth = 720): Promise<string> {
  if (!file.type.startsWith("image/") || file.size > MAX_SOURCE_BYTES) {
    throw new Error("Invalid or oversized image file");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image load failed"));
      el.src = objectUrl;
    });

    const ratio = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * ratio));
    const height = Math.max(1, Math.round(img.naturalHeight * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(img, 0, 0, width, height);

    try {
      const webp = canvas.toDataURL("image/webp", 0.82);
      if (webp.startsWith("data:image/webp")) return webp;
    } catch {
      // Fall back to JPEG
    }
    return canvas.toDataURL("image/jpeg", 0.84);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
