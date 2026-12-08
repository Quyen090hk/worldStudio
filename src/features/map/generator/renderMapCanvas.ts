import type {
  GeneratedMapData,
  MapRiverPath,
  MapStateRecord,
  MapViewStyle,
  ProvinceStageState,
} from "../types";
import { BIOME_HEX, heightToColorRgb } from "./climateBiomesRivers";
import { SEA_LEVEL } from "./heightmap";

type CanvasSurface = HTMLCanvasElement | OffscreenCanvas;

/** 在支持 OffscreenCanvas 的 Worker/浏览器中创建离屏表面，否则回退到 DOM Canvas 或 null。 */
function createSurface(width: number, height: number): CanvasSurface | null {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  return createOffscreenCanvas(width, height);
}

/** 将渲染表面编码为 PNG Blob，兼容 OffscreenCanvas 与 HTMLCanvasElement。 */
async function surfaceToPngBlob(surface: CanvasSurface): Promise<Blob> {
  if ("convertToBlob" in surface && typeof surface.convertToBlob === "function") {
    return await surface.convertToBlob({ type: "image/png" });
  }
  const htmlCanvas = surface as HTMLCanvasElement;
  return await new Promise<Blob>((resolve) => {
    if (typeof htmlCanvas.toBlob !== "function") {
      resolve(new Blob(["procedural-map"], { type: "image/png" }));
      return;
    }
    htmlCanvas.toBlob((blob) => {
      resolve(blob ?? new Blob(["procedural-map"], { type: "image/png" }));
    }, "image/png");
  });
}

/** 在无 DOM Canvas 的 Node 测试环境中安全返回 null，在浏览器中创建离屏 Canvas。 */
function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** 将像素高度场与河流路径渲染为自然地形 + 山体阴影底图 Blob。 */
export async function renderTerrainBaseBlob(
  heightPixels: Uint8Array,
  rasterW: number,
  rasterH: number,
  rivers: MapRiverPath[],
  logicalW: number,
  logicalH: number,
): Promise<Blob> {
  const canvas = createSurface(logicalW, logicalH);
  if (!canvas) {
    return new Blob(["procedural-map"], { type: "image/png" });
  }
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) {
    return new Blob(["procedural-map"], { type: "image/png" });
  }

  // 先在工作栅格尺寸上构建带 Hillshade 浮雕与海深渐变的 ImageData，再平滑放大至逻辑画布尺寸
  const workCanvas = createSurface(rasterW, rasterH);
  const workCtx = workCanvas?.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!workCanvas || !workCtx) {
    return new Blob(["procedural-map"], { type: "image/png" });
  }
  const imgData = workCtx.createImageData(rasterW, rasterH);
  const data = imgData.data;

  for (let y = 0; y < rasterH; y += 1) {
    const yUp = Math.max(0, y - 1);
    const yDn = Math.min(rasterH - 1, y + 1);
    for (let x = 0; x < rasterW; x += 1) {
      const idx = y * rasterW + x;
      const hVal = heightPixels[idx];
      const outOffset = idx * 4;
      if (hVal < SEA_LEVEL) {
        // 海洋深度梯度：深海 #29527a -> 浅海 #4b86b4 -> 浅滩 #6da8c9
        const depthT = Math.max(0, Math.min(1, hVal / (SEA_LEVEL - 1)));
        const r = Math.round(42 + depthT * 64);
        const g = Math.round(82 + depthT * 84);
        const b = Math.round(122 + depthT * 78);
        data[outOffset] = r;
        data[outOffset + 1] = g;
        data[outOffset + 2] = b;
        data[outOffset + 3] = 255;
      } else {
        const xL = Math.max(0, x - 1);
        const xR = Math.min(rasterW - 1, x + 1);
        const dx = (heightPixels[y * rasterW + xR] - heightPixels[y * rasterW + xL]) * 0.5;
        const dy = (heightPixels[yDn * rasterW + x] - heightPixels[yUp * rasterW + x]) * 0.5;
        // 西北光源 (-1, -1) 山体阴影系数
        const shade = Math.max(-0.22, Math.min(0.22, (-dx - dy) * 0.015));
        const [baseR, baseG, baseB] = heightToColorRgb(hVal);
        const mult = 1 + shade;
        data[outOffset] = Math.max(0, Math.min(255, Math.round(baseR * mult)));
        data[outOffset + 1] = Math.max(0, Math.min(255, Math.round(baseG * mult)));
        data[outOffset + 2] = Math.max(0, Math.min(255, Math.round(baseB * mult)));
        data[outOffset + 3] = 255;
      }
    }
  }
  workCtx.putImageData(imgData, 0, 0);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(workCanvas, 0, 0, logicalW, logicalH);

  // 叠加柔和羊皮纸微纹理经纬线与河流路径
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  for (let gx = 1; gx < 8; gx += 1) {
    const x = (logicalW / 8) * gx;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, logicalH);
    ctx.stroke();
  }
  for (let gy = 1; gy < 5; gy += 1) {
    const y = (logicalH / 5) * gy;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(logicalW, y);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const river of rivers) {
    if (river.points.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(river.points[0][0], river.points[0][1]);
    for (let i = 1; i < river.points.length - 1; i += 1) {
      const mx = (river.points[i][0] + river.points[i + 1][0]) / 2;
      const my = (river.points[i][1] + river.points[i + 1][1]) / 2;
      ctx.quadraticCurveTo(river.points[i][0], river.points[i][1], mx, my);
    }
    const last = river.points[river.points.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.strokeStyle = "rgba(56, 118, 178, 0.85)";
    ctx.lineWidth = river.width;
    ctx.stroke();
  }
  ctx.restore();

  return await surfaceToPngBlob(canvas);
}

/**
 * 离屏合成历史事件快照的轻量 16:9 缩略图 Data URL（480×270），
 * 包含底图（若已加载）、政区色彩、交战区斜向红纹、前线边界与国名标注。
 */
export function renderSnapshotThumbnailDataUrl(
  data: GeneratedMapData,
  states: MapStateRecord[],
  provinces: Record<string, ProvinceStageState>,
  terrainSource?: HTMLImageElement | string | null,
  viewStyle: MapViewStyle = "hybrid",
): string | null {
  const thumbW = 480;
  const thumbH = 270;
  const canvas = createOffscreenCanvas(thumbW, thumbH);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const sx = thumbW / data.width;
  const sy = thumbH / data.height;

  ctx.fillStyle = "#356491";
  ctx.fillRect(0, 0, thumbW, thumbH);
  if (terrainSource && typeof terrainSource !== "string" && terrainSource.complete && terrainSource.naturalWidth > 0) {
    ctx.drawImage(terrainSource, 0, 0, thumbW, thumbH);
  }

  const stateById = new Map(states.map((s) => [s.id, s]));

  // 制作交战区警戒斜纹图案
  const patternCanvas = createOffscreenCanvas(12, 12);
  let warPattern: CanvasPattern | null = null;
  if (patternCanvas) {
    const pCtx = patternCanvas.getContext("2d");
    if (pCtx) {
      pCtx.strokeStyle = "rgba(220, 38, 38, 0.72)";
      pCtx.lineWidth = 3;
      pCtx.beginPath();
      pCtx.moveTo(-2, 10);
      pCtx.lineTo(10, -2);
      pCtx.moveTo(2, 14);
      pCtx.lineTo(14, 2);
      pCtx.stroke();
      warPattern = ctx.createPattern(patternCanvas, "repeat");
    }
  }

  // 绘制省份填充与边界
  for (const geom of data.provinces) {
    const stage = provinces[geom.id];
    const owner = stage?.ownerStateId ? stateById.get(stage.ownerStateId) : undefined;
    const fill = viewStyle === "biome"
      ? (BIOME_HEX[geom.biomeId] ?? "#88a472")
      : stage?.customColor || owner?.color || "#b8ad94";

    ctx.beginPath();
    for (const ring of geom.rings) {
      if (ring.length < 3) continue;
      ctx.moveTo(ring[0][0] * sx, ring[0][1] * sy);
      for (let i = 1; i < ring.length; i += 1) {
        ctx.lineTo(ring[i][0] * sx, ring[i][1] * sy);
      }
      ctx.closePath();
    }

    if (viewStyle !== "terrain") {
      ctx.save();
      ctx.globalAlpha = viewStyle === "political" ? 0.85 : 0.56;
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }

    if (stage?.status === "warzone" || stage?.status === "besieged") {
      if (warPattern) {
        ctx.save();
        ctx.fillStyle = warPattern;
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (stage?.status === "occupied") {
      ctx.save();
      ctx.fillStyle = "rgba(217, 119, 6, 0.35)";
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "#d97706";
      ctx.lineWidth = 1.1;
      ctx.stroke();
    } else {
      ctx.strokeStyle = "rgba(24, 24, 27, 0.35)";
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }

  // 绘制简明国名中心标签
  ctx.save();
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const state of states) {
    let sumX = 0;
    let sumY = 0;
    let areaSum = 0;
    for (const geom of data.provinces) {
      if (provinces[geom.id]?.ownerStateId !== state.id) continue;
      sumX += geom.center[0] * geom.area;
      sumY += geom.center[1] * geom.area;
      areaSum += geom.area;
    }
    if (areaSum <= 0) continue;
    const lx = (sumX / areaSum) * sx;
    const ly = (sumY / areaSum) * sy;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
    ctx.lineWidth = 3;
    ctx.strokeText(state.name, lx, ly);
    ctx.fillStyle = "#18181b";
    ctx.fillText(state.name, lx, ly);
  }
  ctx.restore();

  try {
    return canvas.toDataURL("image/webp", 0.78);
  } catch {
    return canvas.toDataURL("image/jpeg", 0.8);
  }
}
