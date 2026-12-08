import type { HeightSourceId, MapTemplateId } from "../types";
import { createNoise2D, createPrng, createSimplex2D, fbm, hashStringSeed, makeFbm01, makeWarpedFbm01 } from "./prng";
import type { VoronoiGrid } from "./voronoi";

export const SEA_LEVEL = 20;

type MorphologyPreset = {
  landRatio: number;
  noiseLandMax: number;
  structLandMax: number;
  ridges: { count: [number, number]; h: [number, number] };
  plateaus: { count: [number, number]; radius: [number, number]; lift: [number, number] };
  hills: { count: [number, number]; h: [number, number] };
  plates: {
    major: [number, number];
    minor: [number, number];
    minorWeight: [number, number];
    box: [number, number];
    narrowProb: number;
    narrowGap: [number, number];
    wideGap: [number, number];
    bridgeProb: number;
    gulfProb: number;
    innerSeaProb: number;
    chains: [number, number];
    flood?: {
      octaves: number;
      gain: number;
      wavelength: number;
      channelWavelength: number;
      channelSharp: number;
      channelDepth: number;
      shatterBase: number;
      shatterZone: number;
      zoneThreshold: number;
      zoneDrop: number;
      edgeSeaMul: number;
      minIslandCells: number;
      minLakeCells: number;
    };
  };
};

export const MORPHOLOGY_PRESETS: Record<MapTemplateId, MorphologyPreset> = {
  continents: {
    landRatio: 0.38,
    noiseLandMax: 88,
    structLandMax: 85,
    ridges: { count: [3, 5], h: [38, 55] },
    plateaus: { count: [1, 2], radius: [4, 7], lift: [15, 21] },
    hills: { count: [6, 8], h: [10, 18] },
    plates: {
      major: [3.5, 5.5],
      minor: [1, 3],
      minorWeight: [0.1, 0.28],
      box: [0.17, 0.23],
      narrowProb: 0.45,
      narrowGap: [3, 5],
      wideGap: [0.16, 0.34],
      bridgeProb: 0.2,
      gulfProb: 0.6,
      innerSeaProb: 0.3,
      chains: [2, 4],
    },
  },
  pangea: {
    landRatio: 0.45,
    noiseLandMax: 88,
    structLandMax: 85,
    ridges: { count: [5, 7], h: [35, 50] },
    plateaus: { count: [2, 3], radius: [5, 9], lift: [14, 20] },
    hills: { count: [8, 10], h: [10, 16] },
    plates: {
      major: [3, 4],
      minor: [1, 2],
      minorWeight: [0.08, 0.2],
      box: [0.24, 0.26],
      narrowProb: 0.85,
      narrowGap: [2.5, 4],
      wideGap: [0.1, 0.18],
      bridgeProb: 0.85,
      gulfProb: 0.75,
      innerSeaProb: 0.45,
      chains: [1, 3],
    },
  },
  archipelago: {
    landRatio: 0.22,
    noiseLandMax: 78,
    structLandMax: 70,
    ridges: { count: [2, 3], h: [30, 40] },
    plateaus: { count: [0, 0], radius: [0, 0], lift: [0, 0] },
    hills: { count: [4, 6], h: [8, 14] },
    plates: {
      major: [6, 9],
      minor: [6, 10],
      minorWeight: [0.15, 0.45],
      box: [0.1, 0.14],
      narrowProb: 0.4,
      narrowGap: [3.5, 5.5],
      wideGap: [0.25, 0.5],
      bridgeProb: 0.1,
      gulfProb: 0.4,
      innerSeaProb: 0,
      chains: [4, 7],
    },
  },
  drowned: {
    landRatio: 0.5,
    noiseLandMax: 86,
    structLandMax: 82,
    ridges: { count: [3, 5], h: [34, 50] },
    plateaus: { count: [1, 2], radius: [4, 7], lift: [12, 18] },
    hills: { count: [4, 6], h: [10, 16] },
    plates: {
      major: [5, 7],
      minor: [0, 1],
      minorWeight: [0.15, 0.3],
      box: [0.05, 0.06],
      narrowProb: 0.5,
      narrowGap: [2.5, 4],
      wideGap: [0.1, 0.2],
      bridgeProb: 0.7,
      gulfProb: 0.8,
      innerSeaProb: 0.5,
      chains: [2, 4],
      flood: {
        octaves: 3,
        gain: 0.5,
        wavelength: 0.3,
        channelWavelength: 0.8,
        channelSharp: 4,
        channelDepth: 0.75,
        shatterBase: 0.1,
        shatterZone: 0.6,
        zoneThreshold: 0.4,
        zoneDrop: 0.35,
        edgeSeaMul: 0,
        minIslandCells: 2,
        minLakeCells: 2,
      },
    },
  },
  island: {
    landRatio: 0.15,
    noiseLandMax: 84,
    structLandMax: 80,
    ridges: { count: [1, 2], h: [30, 45] },
    plateaus: { count: [0, 1], radius: [3, 4], lift: [12, 16] },
    hills: { count: [3, 4], h: [8, 12] },
    plates: {
      major: [1, 1],
      minor: [0, 2],
      minorWeight: [0.06, 0.15],
      box: [0.42, 0.42],
      narrowProb: 0.5,
      narrowGap: [3.5, 5.5],
      wideGap: [0.2, 0.4],
      bridgeProb: 0.2,
      gulfProb: 0.6,
      innerSeaProb: 0.2,
      chains: [1, 3],
    },
  },
};

type EllipseLobe = { x: number; y: number; a: number; b: number; cos: number; sin: number };
type ContinentSite = { x: number; y: number; r: number; major: boolean; lobes: EllipseLobe[] };

const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const randIn = (prng: () => number, range: readonly [number, number]) => range[0] + prng() * (range[1] - range[0]);
const randInt = (prng: () => number, range: readonly [number, number]) =>
  range[0] + Math.floor(prng() * (range[1] - range[0] + 1));

function makeLobe(x: number, y: number, a: number, b: number, angle: number): EllipseLobe {
  return { x, y, a, b, cos: Math.cos(angle), sin: Math.sin(angle) };
}

function ellipseDist(lobe: EllipseLobe, px: number, py: number): number {
  const dx = px - lobe.x;
  const dy = py - lobe.y;
  const u = (dx * lobe.cos + dy * lobe.sin) / lobe.a;
  const v = (-dx * lobe.sin + dy * lobe.cos) / lobe.b;
  return Math.sqrt(u * u + v * v);
}

/** 对多叶板块求 Log-Sum-Exp 光滑并集距离场。 */
function evalContinentUnion(site: ContinentSite, px: number, py: number): number {
  let sumExp = 0;
  let maxVal = -Infinity;
  for (const lobe of site.lobes) {
    const val = 1 - ellipseDist(lobe, px, py);
    if (val > maxVal) {
      sumExp = sumExp * Math.exp(7 * (maxVal - val)) + 1;
      maxVal = val;
    } else {
      sumExp += Math.exp(7 * (val - maxVal));
    }
  }
  return maxVal + Math.log(sumExp) / 7;
}

/** 执行 FMS v2 分位数高度校准，精确锚定海陆比例与 `SEA_LEVEL = 20`。 */
export function calibrateHeights(
  field: Float32Array,
  options: { landRatio: number; seaFloorMin?: number; landMax?: number; landExp?: number },
): Uint8Array {
  const { landRatio, seaFloorMin = 2, landMax = 80, landExp = 1.4 } = options;
  const n = field.length;
  const out = new Uint8Array(n);
  if (!n) return out;
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i += 1) order[i] = i;
  order.sort((a, b) => field[a] + 1e-7 * a - (field[b] + 1e-7 * b));
  const landCount = Math.min(n - 1, Math.max(1, Math.round(n * landRatio)));
  const split = n - landCount;
  const seaRef = field[order[split]];
  const peakIdx = Math.min(n - 1, split + Math.max(0, Math.ceil(0.995 * (landCount - 1))));
  const span = Math.max(1e-9, field[order[peakIdx]] - seaRef);
  const seaDenom = Math.max(1, split - 1);
  for (let idx = 0; idx < n; idx += 1) {
    const cell = order[idx];
    if (idx < split) {
      out[cell] = Math.round(seaFloorMin + (idx / seaDenom) * (SEA_LEVEL - 1 - seaFloorMin));
    } else {
      const t = Math.min(1, Math.max(0, (field[cell] - seaRef) / span));
      out[cell] = Math.round(SEA_LEVEL + Math.pow(t, landExp) * (landMax - SEA_LEVEL));
    }
  }
  return out;
}

function getBlobPower(cellsDesired: number): number {
  const table: Array<[number, number]> = [
    [1000, 0.93],
    [2000, 0.95],
    [5000, 0.97],
    [10000, 0.98],
    [20000, 0.99],
    [30000, 0.991],
    [40000, 0.993],
    [50000, 0.994],
    [60000, 0.995],
    [80000, 0.996],
    [100000, 0.9973],
  ];
  let best = table[0];
  for (const entry of table) {
    if (Math.abs(entry[0] - cellsDesired) < Math.abs(best[0] - cellsDesired)) best = entry;
  }
  return best[1];
}

function getLinePower(cellsDesired: number): number {
  const table: Array<[number, number]> = [
    [1000, 0.75],
    [2000, 0.77],
    [5000, 0.79],
    [10000, 0.81],
    [20000, 0.82],
    [40000, 0.84],
    [60000, 0.87],
    [80000, 0.91],
  ];
  let best = table[0];
  for (const entry of table) {
    if (Math.abs(entry[0] - cellsDesired) < Math.abs(best[0] - cellsDesired)) best = entry;
  }
  return best[1];
}

function findGridCell(x: number, y: number, grid: VoronoiGrid): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i += 1) {
    const dx = grid.points[i][0] - x;
    const dy = grid.points[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function addBlob(
  heights: Float32Array,
  grid: VoronoiGrid,
  power: number,
  prng: () => number,
  peak: number,
  x: number,
  y: number,
) {
  const neighbors = grid.cells.c;
  const n = heights.length;
  const delta = new Float32Array(n);
  const start = findGridCell(x, y, grid);
  delta[start] = peak;
  const queue = [start];
  for (let q = 0; q < queue.length; q += 1) {
    const cur = queue[q];
    const nextPower = Math.pow(delta[cur], power);
    for (const nb of neighbors[cur]) {
      if (delta[nb] === 0) {
        delta[nb] = nextPower * (0.2 * prng() + 0.9);
        if (delta[nb] > 1) queue.push(nb);
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    if (delta[i]) heights[i] = Math.min(110, heights[i] + delta[i]);
  }
}

function walkRidge(grid: VoronoiGrid, prng: () => number, start: number, end: number): number[] {
  const neighbors = grid.cells.c;
  const pts = grid.points;
  const visited = new Uint8Array(pts.length);
  const path = [start];
  visited[start] = 1;
  const ex = pts[end][0];
  const ey = pts[end][1];
  let cur = start;
  for (let step = 0; cur !== end && step < 4000; step += 1) {
    let bestScore = Infinity;
    let bestNext = -1;
    for (const nb of neighbors[cur]) {
      if (visited[nb]) continue;
      let d2 = (ex - pts[nb][0]) ** 2 + (ey - pts[nb][1]) ** 2;
      if (prng() > 0.85) d2 /= 2;
      if (d2 < bestScore) {
        bestScore = d2;
        bestNext = nb;
      }
    }
    if (bestNext < 0) break;
    cur = bestNext;
    path.push(cur);
    visited[cur] = 1;
  }
  return path;
}

function addRidge(
  heights: Float32Array,
  grid: VoronoiGrid,
  prng: () => number,
  linePower: number,
  peak: number,
  path: number[],
) {
  const neighbors = grid.cells.c;
  const seen = new Uint8Array(heights.length);
  for (const c of path) seen[c] = 1;
  let frontier = path.slice();
  let curPeak = peak;
  let rings = 0;
  while (frontier.length > 0) {
    const batch = frontier;
    frontier = [];
    rings += 1;
    for (const c of batch) {
      heights[c] = Math.min(110, heights[c] + curPeak * (0.3 * prng() + 0.85));
    }
    curPeak = Math.pow(curPeak, linePower) - 1;
    if (curPeak < 2) break;
    for (const c of batch) {
      for (const nb of neighbors[c]) {
        if (!seen[nb]) {
          seen[nb] = 1;
          frontier.push(nb);
        }
      }
    }
  }
  for (let i = 0; i < path.length; i += 6) {
    let cur = path[i];
    for (let r = 0; r < rings; r += 1) {
      const nbs = neighbors[cur];
      if (!nbs?.length) break;
      let low = nbs[0];
      for (const nb of nbs) {
        if (heights[nb] < heights[low]) low = nb;
      }
      heights[low] = (2 * heights[cur] + heights[low]) / 3;
      cur = low;
    }
  }
}

function addPlateau(
  heights: Float32Array,
  grid: VoronoiGrid,
  prng: () => number,
  center: number,
  radius: number,
  targetLift: number,
) {
  const neighbors = grid.cells.c;
  const n = heights.length;
  const dist = new Int32Array(n).fill(-1);
  dist[center] = 0;
  const queue = [center];
  for (let q = 0; q < queue.length; q += 1) {
    const cur = queue[q];
    if (dist[cur] >= radius) continue;
    for (const nb of neighbors[cur]) {
      if (dist[nb] < 0) {
        dist[nb] = dist[cur] + 1;
        queue.push(nb);
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    if (dist[i] < 0) continue;
    const tNorm = dist[i] / Math.max(1, radius);
    let blend = 1;
    if (tNorm >= 0.7) {
      const u = Math.min(1, (tNorm - 0.7) / 0.3);
      blend = 1 - u * u * (3 - 2 * u);
    }
    const val = heights[i] * (1 - blend) + (targetLift + (4 * prng() - 2)) * blend;
    if (val > heights[i]) heights[i] = Math.min(110, val);
  }
}

function smoothPass(heights: Float32Array, grid: VoronoiGrid, weight = 2) {
  const neighbors = grid.cells.c;
  const copy = Float32Array.from(heights);
  for (let i = 0; i < heights.length; i += 1) {
    let sum = copy[i];
    let count = 1;
    for (const nb of neighbors[i]) {
      sum += copy[nb];
      count += 1;
    }
    heights[i] = (copy[i] * (weight - 1) + sum / count) / weight;
  }
}

function fillSinglePits(field: Float32Array, grid: VoronoiGrid, passes = 2) {
  const neighbors = grid.cells.c;
  for (let p = 0; p < passes; p += 1) {
    for (let i = 0; i < field.length; i += 1) {
      const nbs = neighbors[i];
      if (!nbs?.length) continue;
      let minNb = Infinity;
      for (const nb of nbs) {
        if (field[nb] < minNb) minNb = field[nb];
      }
      if (field[i] < minNb) field[i] = minNb + 0.05;
    }
  }
}

function computeInlandDepth(mask: Uint8Array, grid: VoronoiGrid): Int32Array {
  const neighbors = grid.cells.c;
  const n = mask.length;
  const dist = new Int32Array(n).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (!mask[i]) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  if (!queue.length) {
    dist.fill(1);
    return dist;
  }
  for (let q = 0; q < queue.length; q += 1) {
    const cur = queue[q];
    for (const nb of neighbors[cur]) {
      if (dist[nb] < 0) {
        dist[nb] = dist[cur] + 1;
        queue.push(nb);
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    if (dist[i] < 0) dist[i] = 0;
  }
  return dist;
}

function pickRidgeEndpoints(
  prng: () => number,
  points: Array<[number, number]>,
  candidates: number[],
  minDist: number,
  maxDist: number,
): [number, number] | null {
  if (candidates.length < 2) return null;
  let a = -1;
  let b = -1;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    a = candidates[Math.floor(prng() * candidates.length)];
    b = candidates[Math.floor(prng() * candidates.length)];
    if (a === b) continue;
    const d = Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
    if (d >= minDist && d <= maxDist) return [a, b];
  }
  return a >= 0 && b >= 0 && a !== b ? [a, b] : null;
}

/** 计算板块轮廓场并过滤极小碎岛与小湖泊，返回精确陆地掩码与有符号高度基底。 */
function computeContinentOutline(
  grid: VoronoiGrid,
  template: MapTemplateId,
  prng: () => number,
  params: { landRatio: number; continentScale: number; warpMul: number; edgeSea: number; islands: number },
) {
  const preset = MORPHOLOGY_PRESETS[template];
  const plates = preset.plates;
  const flood = plates.flood;
  const w = grid.width;
  const h = grid.height;
  const edgeSea = params.edgeSea * (flood?.edgeSeaMul ?? 1);
  const unit = Math.sqrt(w * h);
  const normW = w / unit;
  const normH = h / unit;
  const areaScale = Math.pow((w * h) / 12_960_000, 0.25);
  const targetRatio = params.landRatio || preset.landRatio;

  const majorCount = Math.max(1, Math.round(randIn(prng, plates.major) * areaScale / Math.pow(params.continentScale, 1.3)));
  const minorCount = Math.max(0, Math.round(randIn(prng, plates.minor) * areaScale / params.continentScale));
  const clampBox = (v: number) => Math.min(0.4, Math.max(0.02, v));
  const bx = clampBox(plates.box[0] * (0.35 + (0.65 * edgeSea) / 0.35));
  const by = clampBox(plates.box[1] * (0.35 + (0.65 * edgeSea) / 0.35));
  const majorBox = { x0: bx * normW, x1: (1 - bx) * normW, y0: by * normH, y1: (1 - by) * normH };
  const pad = clampBox(0.06 * (0.3 + edgeSea / 0.35));
  const minorBox = { x0: pad * normW, x1: (1 - pad) * normW, y0: pad * normH, y1: (1 - pad) * normH };

  const weights: number[] = [];
  for (let i = 0; i < majorCount; i += 1) weights.push(randIn(prng, [0.6, 1.4]));
  for (let i = 0; i < minorCount; i += 1) weights.push(randIn(prng, plates.minorWeight));
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  const sites: ContinentSite[] = [];

  for (let i = 0; i < weights.length; i += 1) {
    const isMajor = i < majorCount;
    const radius = Math.sqrt((1.2 * targetRatio * weights[i]) / weightSum / (1.35 * Math.PI));
    let sx = 0;
    let sy = 0;
    if (isMajor) {
      let bestScore = -Infinity;
      for (let c = 0; c < 14; c += 1) {
        const cx = majorBox.x0 + prng() * (majorBox.x1 - majorBox.x0);
        const cy = majorBox.y0 + prng() * (majorBox.y1 - majorBox.y0);
        let minRatio = Infinity;
        for (const existing of sites) {
          const d = Math.hypot(cx - existing.x, cy - existing.y) / (existing.r + radius);
          if (d < minRatio) minRatio = d;
        }
        if (minRatio > bestScore) {
          bestScore = minRatio;
          sx = cx;
          sy = cy;
        }
      }
    } else {
      const anchor = sites[Math.floor(prng() * majorCount)];
      const ang = prng() * Math.PI * 2;
      const dist = anchor.r * randIn(prng, [1.05, 1.45]) + radius;
      sx = Math.min(minorBox.x1, Math.max(minorBox.x0, anchor.x + Math.cos(ang) * dist));
      sy = Math.min(minorBox.y1, Math.max(minorBox.y0, anchor.y + Math.sin(ang) * dist));
    }

    const aspect = randIn(prng, isMajor ? [1.2, 2.4] : [1, 1.8]);
    const lobes: EllipseLobe[] = [makeLobe(sx, sy, radius * Math.sqrt(aspect), radius / Math.sqrt(aspect), prng() * Math.PI)];
    const lobeCount = randInt(prng, isMajor ? [3, 5] : [0, 2]);
    for (let l = 0; l < lobeCount; l += 1) {
      const ang = prng() * Math.PI * 2;
      const off = radius * randIn(prng, [0.55, 1.05]);
      const lr = radius * randIn(prng, [0.28, 0.58]);
      const la = randIn(prng, [1.2, 3]);
      lobes.push(
        makeLobe(
          sx + Math.cos(ang) * off,
          sy + Math.sin(ang) * off,
          lr * Math.sqrt(la),
          lr / Math.sqrt(la),
          ang + randIn(prng, [-0.7, 0.7]),
        ),
      );
    }
    sites.push({ x: sx, y: sy, r: radius, major: isMajor, lobes });
  }

  const siteCount = sites.length;
  const meanR = sites.reduce((acc, s) => acc + s.r, 0) / Math.max(1, siteCount);
  const normSpacing = grid.spacing / unit;
  const gapMat = new Float32Array(siteCount * siteCount);
  const bridgeMat = new Uint8Array(siteCount * siteCount);
  for (let i = 0; i < siteCount; i += 1) {
    for (let j = i + 1; j < siteCount; j += 1) {
      const avgR = (sites[i].r + sites[j].r) / 2;
      const gap = (2 * (prng() < plates.narrowProb ? randIn(prng, plates.narrowGap) * normSpacing : randIn(prng, plates.wideGap) * avgR)) / avgR;
      const hasBridge = prng() < plates.bridgeProb ? 1 : 0;
      gapMat[i * siteCount + j] = gapMat[j * siteCount + i] = gap;
      bridgeMat[i * siteCount + j] = bridgeMat[j * siteCount + i] = hasBridge;
    }
  }

  const gulfs: EllipseLobe[] = [];
  for (const s of sites) {
    if (!s.major) continue;
    const count = prng() < plates.gulfProb ? randInt(prng, [1, 3]) : 0;
    for (let g = 0; g < count; g += 1) {
      const ang = prng() * Math.PI * 2;
      const off = s.r * randIn(prng, [0.5, 0.95]);
      gulfs.push(makeLobe(s.x + Math.cos(ang) * off, s.y + Math.sin(ang) * off, s.r * randIn(prng, [0.45, 0.85]), s.r * randIn(prng, [0.12, 0.26]), ang + randIn(prng, [-0.5, 0.5])));
    }
    if (prng() < plates.innerSeaProb) {
      const ang = prng() * Math.PI * 2;
      const off = s.r * randIn(prng, [0.1, 0.4]);
      const ir = s.r * randIn(prng, [0.16, 0.3]);
      const asp = randIn(prng, [1, 1.8]);
      gulfs.push(makeLobe(s.x + Math.cos(ang) * off, s.y + Math.sin(ang) * off, ir * Math.sqrt(asp), ir / Math.sqrt(asp), prng() * Math.PI));
    }
  }

  const chains: Array<{ x: number; y: number; r: number; peak: number }> = [];
  const chainCount = Math.round(randIn(prng, plates.chains) * params.islands * Math.sqrt(areaScale));
  for (let c = 0; c < chainCount && siteCount > 0; c += 1) {
    const s = sites[Math.floor(prng() * siteCount)];
    const ang = prng() * Math.PI * 2;
    const dist = s.r * randIn(prng, [1.05, 1.45]);
    let cx = s.x + Math.cos(ang) * dist;
    let cy = s.y + Math.sin(ang) * dist;
    let dir = ang + (Math.PI / 2) * (prng() < 0.5 ? 1 : -1) + randIn(prng, [-0.4, 0.4]);
    const curve = randIn(prng, [-0.25, 0.25]);
    const len = randInt(prng, [4, 9]);
    for (let k = 0; k < len; k += 1) {
      const head = k === 0 || prng() < 0.25;
      chains.push({
        x: cx,
        y: cy,
        r: normSpacing * randIn(prng, head ? [2.2, 3.8] : [1.2, 2.2]),
        peak: randIn(prng, [0.45, 0.75]),
      });
      const step = normSpacing * randIn(prng, [2.6, 4.2]);
      dir += curve + randIn(prng, [-0.2, 0.2]);
      cx += Math.cos(dir) * step;
      cy += Math.sin(dir) * step;
    }
  }

  const warpX = makeFbm01(createSimplex2D(prng), { octaves: 3 });
  const warpY = makeFbm01(createSimplex2D(prng), { octaves: 3 });
  const coastFbm = makeWarpedFbm01(prng, { octaves: 4, warpStrength: 0.35 * params.warpMul });
  const bridgeNoise = makeFbm01(createSimplex2D(prng), { octaves: 2 });
  const straitNoise = makeFbm01(createSimplex2D(prng), { octaves: 3 });
  const islandNoise = makeFbm01(createSimplex2D(prng), { octaves: 2 });
  const islandMaskNoise = makeFbm01(createSimplex2D(prng), { octaves: 2 });

  const floodFbm = flood ? makeFbm01(createSimplex2D(prng), { octaves: flood.octaves, gain: flood.gain }) : null;
  const floodSimplex = flood ? createSimplex2D(prng) : null;
  const floodZone = flood ? makeFbm01(createSimplex2D(prng), { octaves: 3 }) : null;

  const invDomain = 1 / (1.3 * meanR);
  const warpAmp = 0.42 * meanR * params.warpMul;
  const invCoast = 1 / (0.42 * meanR);
  const coastAmp = 0.2 + 0.1 * Math.min(1.5, params.warpMul);
  const invBridge = 1 / (0.7 * meanR);
  const edgeMargin = 0.06 + 0.05 * edgeSea;
  const invFlood = flood ? 1 / (meanR * flood.wavelength) : 0;
  const invChan = flood ? 1 / (meanR * flood.channelWavelength) : 0;
  const invZone = 1 / (1.6 * meanR);
  const invIsle = 1 / (6 * normSpacing);
  const invIsleMask = 1 / (0.8 * meanR);

  const n = grid.points.length;
  const field = new Float32Array(n);
  const owner = new Int16Array(n);

  for (let i = 0; i < n; i += 1) {
    const ox = grid.points[i][0] / unit;
    const oy = grid.points[i][1] / unit;
    const wx = ox + (2 * warpX(ox * invDomain, oy * invDomain) - 1) * warpAmp;
    const wy = oy + (2 * warpY(ox * invDomain + 7.1, oy * invDomain + 3.3) - 1) * warpAmp;

    let best = -Infinity;
    let second = -Infinity;
    let bestSite = 0;
    let secondSite = 0;
    for (let s = 0; s < siteCount; s += 1) {
      const val = evalContinentUnion(sites[s], wx, wy);
      if (val > best) {
        second = best;
        secondSite = bestSite;
        best = val;
        bestSite = s;
      } else if (val > second) {
        second = val;
        secondSite = s;
      }
    }
    owner[i] = bestSite;
    let val = best + (2 * coastFbm(ox * invCoast, oy * invCoast) - 1) * coastAmp;

    if (flood && floodFbm && floodSimplex && floodZone) {
      const z = smoothstep((floodZone(ox * invZone, oy * invZone) - flood.zoneThreshold) / 0.18);
      const e = 2 * floodFbm(wx * invFlood, wy * invFlood) - 1;
      let ridge = 0;
      let amp = 1;
      let freq = 1;
      for (let o = 0; o < 3; o += 1) {
        const sVal = Math.pow(1 - Math.abs(floodSimplex(wx * invChan * freq + 17.3 * o, wy * invChan * freq - 9.1 * o)), flood.channelSharp) * amp;
        if (sVal > ridge) ridge = sVal;
        amp *= 0.7;
        freq *= 2;
      }
      val += e * (flood.shatterBase + flood.shatterZone * z) - flood.zoneDrop * z - flood.channelDepth * ridge * (0.2 + 0.8 * z);
    }

    if (params.islands > 0 && best > -0.45 && best < 0.05) {
      const mask = smoothstep((islandMaskNoise(ox * invIsleMask, oy * invIsleMask) - 0.52) / 0.1);
      if (mask > 0) {
        const band = smoothstep((best + 0.45) / 0.2) * smoothstep((0.05 - best) / 0.1);
        const sVal = islandNoise(ox * invIsle, oy * invIsle);
        if (sVal > 0.6) {
          const cand = ((sVal - 0.6) / 0.4) * 1.1 * Math.min(1.5, params.islands) * band * mask - 0.02;
          if (cand > val) val = cand;
        }
      }
    }

    for (const gulf of gulfs) {
      const gd = ellipseDist(gulf, wx, wy);
      if (gd < 1) val -= 0.9 * smoothstep(1 - gd);
    }

    if (siteCount > 1) {
      let gap = gapMat[bestSite * siteCount + secondSite] * (0.6 + 0.8 * straitNoise(ox * invBridge + 11.7, oy * invBridge + 5.9));
      if (bridgeMat[bestSite * siteCount + secondSite]) {
        gap *= smoothstep((bridgeNoise(ox * invBridge, oy * invBridge) - 0.28) / 0.1);
      }
      if (gap > 1e-4) {
        const t = 1 - (best - second) / gap;
        if (t > 0) {
          const k = smoothstep(t);
          val = val * (1 - k) - 0.6 * k;
        }
      }
    }

    for (const ch of chains) {
      const dx = ox - ch.x;
      const dy = oy - ch.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= ch.r * ch.r) continue;
      const cand = ch.peak * (1 - Math.sqrt(d2) / ch.r) - 0.05;
      if (cand > val) val = cand;
    }

    if (edgeSea > 0) {
      const nx = grid.points[i][0] / w;
      const ny = grid.points[i][1] / h;
      const edgeD = Math.min(nx, 1 - nx, ny, 1 - ny);
      val -= 1.8 * (1 - smoothstep(edgeD / edgeMargin)) * edgeSea;
    }
    field[i] = val;
  }

  fillSinglePits(field, grid);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i += 1) order[i] = i;
  order.sort((a, b) => field[a] + 1e-7 * a - (field[b] + 1e-7 * b));
  const targetLand = Math.min(n - 1, Math.max(1, Math.round(n * targetRatio)));
  const land = new Uint8Array(n);
  for (let i = n - targetLand; i < n; i += 1) land[order[i]] = 1;
  const seaCut = field[order[n - targetLand]];

  // 连通域过滤：清理碎岛 (<minIsland) 与内陆小水坑 (<minLake)
  const minIsland = flood?.minIslandCells ?? 3;
  const minLake = flood?.minLakeCells ?? 4;
  const seen = new Uint8Array(n);
  const comp: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (seen[i]) continue;
    const isLand = land[i];
    comp.length = 0;
    comp.push(i);
    seen[i] = 1;
    let touchesBorder = false;
    for (let q = 0; q < comp.length; q += 1) {
      const cur = comp[q];
      if (grid.cells.b[cur]) touchesBorder = true;
      for (const nb of grid.cells.c[cur]) {
        if (!seen[nb] && land[nb] === isLand) {
          seen[nb] = 1;
          comp.push(nb);
        }
      }
    }
    if ((isLand && comp.length < minIsland) || (!isLand && !touchesBorder && comp.length < minLake)) {
      for (const c of comp) land[c] = isLand ? 0 : 1;
    }
  }

  let landCount = 0;
  for (let i = 0; i < n; i += 1) landCount += land[i];
  if (landCount === 0 || landCount === n) {
    land[0] = landCount === 0 ? 1 : 0;
    landCount = landCount === 0 ? 1 : n - 1;
  }

  const signed = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const diff = field[i] - seaCut;
    signed[i] = land[i] ? 0.001 + Math.max(0, diff) : -0.001 + Math.min(0, diff);
  }

  return { land, landCount, signed, owner, sites, unit };
}

/** 按指定的连续场引擎（`hybrid` / `noise` / `structured`）生成网格初始高度 `grid.cells.h`。 */
export function generateHeightfield(
  grid: VoronoiGrid,
  seed: string,
  template: MapTemplateId,
  heightSource: HeightSourceId,
  params: { landRatio: number; continentScale: number; warpMul: number; edgeSea: number; islands: number },
): void {
  const prng = createPrng(seed, `heightgen:${heightSource}`);
  const preset = MORPHOLOGY_PRESETS[template];
  const n = grid.points.length;
  const outline = computeContinentOutline(grid, template, prng, params);
  const { land, landCount, signed, owner, sites, unit } = outline;
  const inlandDepth = computeInlandDepth(land, grid);
  const blobPower = getBlobPower(grid.cellsDesired || n);
  const linePower = getLinePower(grid.cellsDesired || n);

  if (heightSource === "noise") {
    const invLand = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) invLand[i] = land[i] ? 0 : 1;
    const seaDepth = computeInlandDepth(invLand, grid);
    const ridges = new Float32Array(n);
    const bySite: number[][] = sites.map(() => []);
    for (let i = 0; i < n; i += 1) {
      if (land[i] && inlandDepth[i] >= 2) bySite[owner[i]].push(i);
    }
    for (let s = 0; s < sites.length; s += 1) {
      const cands = bySite[s];
      if (cands.length < 12) continue;
      const rPx = sites[s].r * unit;
      const rCount = sites[s].major ? randInt(prng, [1, 3]) : prng() < 0.4 ? 1 : 0;
      for (let k = 0; k < rCount; k += 1) {
        const pair = pickRidgeEndpoints(prng, grid.points, cands, 0.7 * rPx, 1.7 * rPx);
        if (!pair) break;
        const path = walkRidge(grid, prng, pair[0], pair[1]);
        if (path.length < 3) continue;
        addRidge(ridges, grid, prng, linePower, sites[s].major ? randIn(prng, [30, 48]) : randIn(prng, [20, 32]), path);
      }
    }
    const diffused = Float32Array.from(ridges);
    for (let i = 0; i < 6; i += 1) smoothPass(diffused, grid, 1);
    const midN = makeFbm01(createSimplex2D(prng), { octaves: 3 });
    const highN = makeFbm01(createSimplex2D(prng), { octaves: 3 });
    const seaN = makeFbm01(createSimplex2D(prng), { octaves: 2 });
    const meanR = sites.length ? sites.reduce((a, s) => a + s.r, 0) / sites.length : 0.2;
    const invM = 1 / (0.7 * meanR);
    const invH = 1 / (0.18 * meanR);
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const nx = grid.points[i][0] / unit;
      const ny = grid.points[i][1] / unit;
      if (land[i]) {
        const d = inlandDepth[i];
        const lift = 0.08 + 0.4 * (1 - Math.exp(-d / 9));
        const m = 0.25 * (2 * midN(nx * invM, ny * invM) - 1) * Math.min(1, d / 3);
        const hi = 0.03 * (2 * highN(nx * invH, ny * invH) - 1);
        raw[i] = 0.001 + Math.max(0.01, lift + m + hi + (ridges[i] + 1.6 * diffused[i]) / 100);
      } else {
        const drop = 1 - Math.exp(-seaDepth[i] / 5) + 0.12 * (2 * seaN(nx * invM, ny * invM) - 1);
        raw[i] = -0.001 - Math.max(0, drop);
      }
    }
    grid.cells.h = calibrateHeights(raw, { landRatio: landCount / n, landMax: preset.noiseLandMax, landExp: 0.95 });
    return;
  }

  const baseCalibrated = calibrateHeights(signed, { landRatio: landCount / n, landMax: 70, landExp: 1.4 });
  const work = Float32Array.from(baseCalibrated);
  if (heightSource === "structured") {
    for (let i = 0; i < n; i += 1) {
      if (land[i]) work[i] = 22 + 16 * (1 - Math.exp(-inlandDepth[i] / 8));
      else work[i] = Math.min(work[i], SEA_LEVEL - 1);
    }
  }

  const inlandVals: number[] = [];
  for (let i = 0; i < n; i += 1) if (land[i]) inlandVals.push(inlandDepth[i]);
  inlandVals.sort((a, b) => a - b);
  const cutoff = inlandVals[Math.min(inlandVals.length - 1, Math.floor(inlandVals.length * 0.7))] ?? 1;
  const inlandPool: number[] = [];
  for (let i = 0; i < n; i += 1) if (land[i] && inlandDepth[i] >= cutoff) inlandPool.push(i);

  const equivW = Math.sqrt(grid.width * grid.height * (16 / 9));
  const ridgeCount = randInt(prng, preset.ridges.count);
  const ridgeCells = new Set<number>();
  for (let i = 0; i < ridgeCount; i += 1) {
    const pair = pickRidgeEndpoints(prng, grid.points, inlandPool, equivW / 6, equivW / 3);
    if (!pair) break;
    const path = walkRidge(grid, prng, pair[0], pair[1]);
    if (path.length < 2) continue;
    addRidge(work, grid, prng, linePower, randIn(prng, heightSource === "structured" ? preset.ridges.h : [34, 50]), path);
    for (const c of path) ridgeCells.add(c);
  }

  const plateauTarget = heightSource === "structured"
    ? randInt(prng, preset.plateaus.count)
    : Math.round(randInt(prng, preset.plateaus.count) / 2);
  if (plateauTarget > 0 && inlandPool.length > 0) {
    const pCands = inlandPool.filter((c) => !ridgeCells.has(c));
    for (let i = 0; i < plateauTarget && pCands.length > 0; i += 1) {
      const c = pCands[Math.floor(prng() * pCands.length)];
      const rad = Math.max(2, randInt(prng, preset.plateaus.radius));
      addPlateau(work, grid, prng, c, rad, work[c] + randIn(prng, preset.plateaus.lift));
    }
  }

  const landCells: number[] = [];
  for (let i = 0; i < n; i += 1) if (land[i]) landCells.push(i);
  const hillCount = heightSource === "structured"
    ? randInt(prng, preset.hills.count)
    : Math.round(randInt(prng, preset.hills.count) / 2);
  for (let i = 0; i < hillCount && landCells.length > 0; i += 1) {
    const c = landCells[Math.floor(prng() * landCells.length)];
    addBlob(work, grid, blobPower, prng, randIn(prng, heightSource === "structured" ? preset.hills.h : [8, 14]), grid.points[c][0], grid.points[c][1]);
  }

  smoothPass(work, grid, 2);
  if (heightSource === "structured") smoothPass(work, grid, 2);

  const detail = makeFbm01(createSimplex2D(prng), { octaves: 4 });
  const detailFreq = 6 / Math.max(grid.width, grid.height);
  for (let i = 0; i < n; i += 1) {
    work[i] += 3 * (2 * detail(grid.points[i][0] * detailFreq, grid.points[i][1] * detailFreq) - 1);
  }
  fillSinglePits(work, grid);
  for (let i = 0; i < n; i += 1) {
    work[i] = land[i] ? Math.max(work[i], SEA_LEVEL + 0.5) : Math.min(baseCalibrated[i], SEA_LEVEL - 0.5);
  }

  grid.cells.h = calibrateHeights(work, {
    landRatio: landCount / n,
    landMax: heightSource === "structured" ? preset.structLandMax : Math.min(preset.structLandMax, 80),
    landExp: heightSource === "structured" ? 1.25 : 1.15,
  });
}

/** 计算 2-pass 8-邻域 Chamfer 距离场及最近源像素索引。 */
function computeChamferDistance(
  mask: Uint8Array,
  w: number,
  h: number,
  targetVal: number,
): { dist: Float32Array; nearest: Int32Array } {
  const total = w * h;
  const dist = new Float32Array(total);
  const nearest = new Int32Array(total).fill(-1);
  const INF = 1e6;
  for (let i = 0; i < total; i += 1) {
    if (mask[i] === targetVal) {
      dist[i] = 0;
      nearest[i] = i;
    } else {
      dist[i] = INF;
    }
  }
  const SQRT2 = 1.41421356;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      if (dist[idx] === 0) continue;
      let bestD = dist[idx];
      let bestN = nearest[idx];
      if (x > 0) {
        const d = dist[idx - 1] + 1;
        if (d < bestD) { bestD = d; bestN = nearest[idx - 1]; }
      }
      if (y > 0) {
        const up = idx - w;
        const d = dist[up] + 1;
        if (d < bestD) { bestD = d; bestN = nearest[up]; }
        if (x > 0) {
          const d2 = dist[up - 1] + SQRT2;
          if (d2 < bestD) { bestD = d2; bestN = nearest[up - 1]; }
        }
        if (x + 1 < w) {
          const d2 = dist[up + 1] + SQRT2;
          if (d2 < bestD) { bestD = d2; bestN = nearest[up + 1]; }
        }
      }
      dist[idx] = bestD;
      nearest[idx] = bestN;
    }
  }
  for (let y = h - 1; y >= 0; y -= 1) {
    for (let x = w - 1; x >= 0; x -= 1) {
      const idx = y * w + x;
      if (dist[idx] === 0) continue;
      let bestD = dist[idx];
      let bestN = nearest[idx];
      if (x + 1 < w) {
        const d = dist[idx + 1] + 1;
        if (d < bestD) { bestD = d; bestN = nearest[idx + 1]; }
      }
      if (y + 1 < h) {
        const dn = idx + w;
        const d = dist[dn] + 1;
        if (d < bestD) { bestD = d; bestN = nearest[dn]; }
        if (x > 0) {
          const d2 = dist[dn - 1] + SQRT2;
          if (d2 < bestD) { bestD = d2; bestN = nearest[dn - 1]; }
        }
        if (x + 1 < w) {
          const d2 = dist[dn + 1] + SQRT2;
          if (d2 < bestD) { bestD = d2; bestN = nearest[dn + 1]; }
        }
      }
      dist[idx] = bestD;
      nearest[idx] = bestN;
    }
  }
  return { dist, nearest };
}

/**
 * 在工作栅格上光栅化 Voronoi 格网，执行 FBM 海岸线侵蚀与形态学去噪，
 * 并通过 `bakePaintedHeightToGrid` 均值回写 `grid.cells.h`。
 */
export function rasterizeAndErodeCoastline(
  grid: VoronoiGrid,
  seed: string,
  rasterW: number,
  rasterH: number,
  erosionAmp: number,
  erosionScale = 26,
): { heightPixels: Uint8Array; cellIdMap: Int32Array; rasterW: number; rasterH: number } {
  const total = rasterW * rasterH;
  const cellIdMap = new Int32Array(total).fill(-1);
  const scaleX = rasterW / grid.width;
  const scaleY = rasterH / grid.height;

  // 构造加速定位箱（分桶查询最近 Voronoi 种子点，保证所有像素无遗漏覆盖）
  const cols = Math.max(1, Math.ceil(grid.width / grid.spacing));
  const rows = Math.max(1, Math.ceil(grid.height / grid.spacing));
  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
  for (let i = 0; i < grid.points.length; i += 1) {
    const bx = Math.min(cols - 1, Math.max(0, Math.floor(grid.points[i][0] / grid.spacing)));
    const by = Math.min(rows - 1, Math.max(0, Math.floor(grid.points[i][1] / grid.spacing)));
    buckets[by * cols + bx].push(i);
  }

  const heightPixels = new Uint8Array(total);
  for (let py = 0; py < rasterH; py += 1) {
    const wy = (py + 0.5) / scaleY;
    const by = Math.min(rows - 1, Math.max(0, Math.floor(wy / grid.spacing)));
    const y0 = Math.max(0, by - 1);
    const y1 = Math.min(rows - 1, by + 1);
    for (let px = 0; px < rasterW; px += 1) {
      const wx = (px + 0.5) / scaleX;
      const bx = Math.min(cols - 1, Math.max(0, Math.floor(wx / grid.spacing)));
      const x0 = Math.max(0, bx - 1);
      const x1 = Math.min(cols - 1, bx + 1);
      let bestId = 0;
      let bestD2 = Infinity;
      for (let ry = y0; ry <= y1; ry += 1) {
        for (let rx = x0; rx <= x1; rx += 1) {
          for (const cid of buckets[ry * cols + rx]) {
            const dx = grid.points[cid][0] - wx;
            const dy = grid.points[cid][1] - wy;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestId = cid;
            }
          }
        }
      }
      const idx = py * rasterW + px;
      cellIdMap[idx] = bestId;
      heightPixels[idx] = grid.cells.h[bestId];
    }
  }

  if (erosionAmp > 0) {
    const amp = erosionAmp * (rasterW / 1600);
    const scale = Math.max(6, erosionScale * (rasterW / 1600));
    const noise2 = createNoise2D(hashStringSeed(`${seed}:coast`));
    const landMask = new Uint8Array(total);
    for (let i = 0; i < total; i += 1) landMask[i] = heightPixels[i] >= SEA_LEVEL ? 1 : 0;

    const toLand = computeChamferDistance(landMask, rasterW, rasterH, 1);
    const toSea = computeChamferDistance(landMask, rasterW, rasterH, 0);
    const eroded = Uint8Array.from(heightPixels);
    const bandLimit = Math.ceil(amp) + 12;

    for (let y = 0; y < rasterH; y += 1) {
      for (let x = 0; x < rasterW; x += 1) {
        const idx = y * rasterW + x;
        if (landMask[idx] === 0 && toLand.dist[idx] <= bandLimit) {
          const nVal = 2 * (fbm(noise2, x / scale, y / scale, 4) - 0.5) * amp;
          if (-toLand.dist[idx] + nVal > 0 && toLand.nearest[idx] >= 0) {
            eroded[idx] = Math.max(SEA_LEVEL, heightPixels[toLand.nearest[idx]]);
          }
        } else if (landMask[idx] === 1 && toSea.dist[idx] <= bandLimit) {
          const nVal = 2 * (fbm(noise2, x / scale, y / scale, 4) - 0.5) * amp;
          if (toSea.dist[idx] + nVal < 0 && toSea.nearest[idx] >= 0) {
            eroded[idx] = Math.min(SEA_LEVEL - 1, heightPixels[toSea.nearest[idx]]);
          }
        }
      }
    }

    // 简化形态学去噪（去除孤立 1px 海/陆毛刺）
    for (let y = 1; y < rasterH - 1; y += 1) {
      for (let x = 1; x < rasterW - 1; x += 1) {
        const idx = y * rasterW + x;
        let landNbs = 0;
        if (eroded[idx - 1] >= SEA_LEVEL) landNbs += 1;
        if (eroded[idx + 1] >= SEA_LEVEL) landNbs += 1;
        if (eroded[idx - rasterW] >= SEA_LEVEL) landNbs += 1;
        if (eroded[idx + rasterW] >= SEA_LEVEL) landNbs += 1;
        if (eroded[idx] >= SEA_LEVEL && landNbs <= 1) eroded[idx] = SEA_LEVEL - 2;
        else if (eroded[idx] < SEA_LEVEL && landNbs >= 3) eroded[idx] = SEA_LEVEL;
      }
    }
    heightPixels.set(eroded);
  }

  // bakePaintedHeightToGrid：将像素均值回写至 grid.cells.h
  const nCells = grid.innerCount;
  const landSum = new Float64Array(nCells);
  const landCnt = new Uint32Array(nCells);
  const seaSum = new Float64Array(nCells);
  const seaCnt = new Uint32Array(nCells);

  for (let i = 0; i < total; i += 1) {
    const cid = cellIdMap[i];
    if (cid < 0 || cid >= nCells) continue;
    const hVal = heightPixels[i];
    if (hVal >= SEA_LEVEL) {
      landSum[cid] += hVal;
      landCnt[cid] += 1;
    } else {
      seaSum[cid] += hVal;
      seaCnt[cid] += 1;
    }
  }
  for (let cid = 0; cid < nCells; cid += 1) {
    if (landCnt[cid] > 0) {
      grid.cells.h[cid] = Math.max(SEA_LEVEL, Math.round(landSum[cid] / landCnt[cid]));
    } else if (seaCnt[cid] > 0) {
      grid.cells.h[cid] = Math.min(SEA_LEVEL - 1, Math.round(seaSum[cid] / seaCnt[cid]));
    }
  }

  return { heightPixels, cellIdMap, rasterW, rasterH };
}
