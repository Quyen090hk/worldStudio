import type { MapRiverPath } from "../types";
import { SEA_LEVEL } from "./heightmap";
import { createPrng } from "./prng";
import type { VoronoiGrid } from "./voronoi";

export const BIOME_NAMES = [
  "Marine",
  "Hot desert",
  "Cold desert",
  "Savannah",
  "Steppe",
  "Tropical seasonal forest",
  "Temperate deciduous broadleaf forest",
  "Tropical rainforest",
  "Subtropical evergreen broadleaf forest",
  "Taiga",
  "Tundra",
  "Snow-covered land",
  "Wetland",
] as const;

export const BIOME_NAMES_ZH = [
  "海洋",
  "热带沙漠",
  "寒带沙漠",
  "热带稀疏草原",
  "草原",
  "热带季节性森林",
  "温带落叶阔叶林",
  "热带雨林",
  "亚热带常绿阔叶林",
  "针叶林",
  "苔原",
  "积雪地带",
  "湿地",
] as const;

export const BIOME_HEX = [
  "#3c82d2",
  "#ffcc00",
  "#ffe68c",
  "#e6dc6e",
  "#aae664",
  "#96e646",
  "#1ec850",
  "#50dc1e",
  "#32be46",
  "#5a8c3c",
  "#b4a064",
  "#dcf0ff",
  "#14b446",
] as const;

export const HEIGHT_STOPS = [
  { h: 20, color: 0xf0e9d2 },
  { h: 32, color: 0xe6dbab },
  { h: 46, color: 0xd1b87d },
  { h: 62, color: 0xb2905a },
  { h: 78, color: 0x8d6e42 },
  { h: 92, color: 0x6f573d },
  { h: 100, color: 0xa89b88 },
] as const;

const BIOME_MATRIX: readonly (readonly number[])[] = [
  [1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 10],
  [3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 9, 9, 9, 9, 10, 10, 10],
  [5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 9, 9, 9, 9, 9, 10, 10, 10],
  [5, 6, 6, 6, 6, 6, 6, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 10, 10, 10],
  [7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9, 10, 10],
];

/** 按 FMS v2 `5×26` 气候矩阵判定单格生物群系 ID（0..12）。 */
export function classifyBiome(
  moisture: number,
  temperature: number,
  height: number,
  hasRiver: boolean,
): number {
  if (height < SEA_LEVEL) return 0;
  if (temperature < -5) return 11;
  if (temperature >= 25 && !hasRiver && moisture < 8) return 1;
  const moistureBand = Math.min(Math.floor(moisture / 5), 4);
  const temperatureBand = Math.floor(Math.min(Math.max(20 - temperature, 0), 25));
  return BIOME_MATRIX[moistureBand][temperatureBand];
}

/** 根据高度值线性插值陆地地形颜色（24-bit RGB 整数）。 */
export function heightToColorRgb(height: number): [number, number, number] {
  const h = Math.max(SEA_LEVEL, Math.min(100, height));
  for (let i = 1; i < HEIGHT_STOPS.length; i += 1) {
    const prev = HEIGHT_STOPS[i - 1];
    const next = HEIGHT_STOPS[i];
    if (h <= next.h) {
      const t = Math.max(0, Math.min(1, (h - prev.h) / (next.h - prev.h || 1)));
      const pr = (prev.color >> 16) & 255;
      const pg = (prev.color >> 8) & 255;
      const pb = prev.color & 255;
      const nr = (next.color >> 16) & 255;
      const ng = (next.color >> 8) & 255;
      const nb = next.color & 255;
      return [
        Math.round(pr + (nr - pr) * t),
        Math.round(pg + (ng - pg) * t),
        Math.round(pb + (nb - pb) * t),
      ];
    }
  }
  const last = HEIGHT_STOPS[HEIGHT_STOPS.length - 1].color;
  return [(last >> 16) & 255, (last >> 8) & 255, last & 255];
}

/** 标注海岸距离场 `grid.cells.t` 与地理水陆特征 ID，并将紧邻海洋的内陆小湖连通破口。 */
export function markupCoastAndFeatures(grid: VoronoiGrid): void {
  const n = grid.innerCount;
  const h = grid.cells.h;
  const t = grid.cells.t;
  const c = grid.cells.c;
  t.fill(0);

  // BFS 计算海洋与陆地各自向内步数：浅岸陆地为 1,2,3...；浅海为 -1,-2,-3...
  const landQueue: number[] = [];
  const seaQueue: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const isLand = h[i] >= SEA_LEVEL;
    let touchesOpposite = false;
    for (const nb of c[i]) {
      if ((h[nb] >= SEA_LEVEL) !== isLand) {
        touchesOpposite = true;
        break;
      }
    }
    if (touchesOpposite) {
      if (isLand) {
        t[i] = 1;
        landQueue.push(i);
      } else {
        t[i] = -1;
        seaQueue.push(i);
      }
    }
  }

  for (let q = 0; q < landQueue.length; q += 1) {
    const cur = landQueue[q];
    if (t[cur] >= 12) continue;
    for (const nb of c[cur]) {
      if (h[nb] >= SEA_LEVEL && t[nb] === 0) {
        t[nb] = t[cur] + 1;
        landQueue.push(nb);
      }
    }
  }
  for (let q = 0; q < seaQueue.length; q += 1) {
    const cur = seaQueue[q];
    if (t[cur] <= -10) continue;
    for (const nb of c[cur]) {
      if (h[nb] < SEA_LEVEL && t[nb] === 0) {
        t[nb] = t[cur] - 1;
        seaQueue.push(nb);
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    if (t[i] === 0) t[i] = h[i] >= SEA_LEVEL ? 12 : -10;
  }
}

/** 计算与 FMS v2 一致的纬度温度场、6 风带降水扩散场、水系河道与每格生物群系。 */
export function computeClimateRiversAndBiomes(
  grid: VoronoiGrid,
  seed: string,
  options: { temperatureOffset: number; precipitation: number },
): {
  biomes: Uint8Array;
  flux: Float32Array;
  riverCells: Uint8Array;
  rivers: MapRiverPath[];
} {
  const n = grid.innerCount;
  const prng = createPrng(seed, "climate");
  const h = grid.cells.h;
  const temp = grid.cells.temp;
  const prec = grid.cells.prec;

  // 1. 温度场（热带 [-20°, 16°] 缓降，高纬向南北极插值 + 海拔直减率）
  const tempEq = 27 + options.temperatureOffset;
  const tempPole = -20 + options.temperatureOffset;
  const latSpan = 110; // 默认跨度 110° 覆盖温带与亚极地
  const latNorth = 60;
  for (let i = 0; i < n; i += 1) {
    const lat = latNorth - (grid.points[i][1] / grid.height) * latSpan;
    let tLat: number;
    if (lat >= -20 && lat <= 16) {
      tLat = tempEq - Math.abs(lat) * 0.15;
    } else if (lat > 16) {
      const ratio = Math.min(1, (lat - 16) / (90 - 16));
      tLat = (tempEq - 16 * 0.15) * (1 - ratio) + tempPole * ratio;
    } else {
      const ratio = Math.min(1, (-20 - lat) / (90 - 20));
      tLat = (tempEq - 20 * 0.15) * (1 - ratio) + tempPole * ratio;
    }
    const elevDrop = h[i] >= SEA_LEVEL ? (Math.pow(Math.max(0, h[i] - 18), 1.8) / 1000) * 6.5 : 0;
    temp[i] = Math.max(-128, Math.min(127, Math.round(tLat - elevDrop)));
  }

  // 2. 6 风带降水扩散（简化沿网格行向顺风推进，保留海洋补湿与高山雨影效应）
  const latPrecWeights = [4, 2, 2, 2, 1, 1, 2, 2, 2, 2, 3, 3, 2, 2, 1, 1, 1, 0.5];
  const basePrec = 120 * Math.pow(Math.max(1000, grid.cellsDesired) / 10000, 0.25) * (options.precipitation / 100);
  const cols = grid.cellsX;
  const rows = Math.max(1, Math.ceil(n / cols));
  prec.fill(0);

  for (let row = 0; row < rows; row += 1) {
    const lat = latNorth - ((row + 0.5) / rows) * latSpan;
    const bandIdx = Math.min(latPrecWeights.length - 1, Math.max(0, Math.floor((90 - Math.abs(lat)) / 5)));
    const weight = latPrecWeights[bandIdx];
    const westToEast = Math.abs(lat) >= 30;
    let humidity = (basePrec * weight) / 10;
    for (let step = 0; step < cols; step += 1) {
      const col = westToEast ? step : cols - 1 - step;
      const idx = row * cols + col;
      if (idx >= n) continue;
      if (temp[idx] < -5) continue;
      if (h[idx] < SEA_LEVEL) {
        humidity = Math.min(140, humidity + 5 * weight);
      } else {
        const prevIdx = westToEast
          ? col > 0 ? idx - 1 : idx
          : col < cols - 1 ? idx + 1 : idx;
        const dh = Math.max(0, h[idx] - h[prevIdx]);
        const drop = Math.min(humidity, Math.max(1, h[idx] / (10 * Math.max(0.5, weight)) + dh * Math.pow(h[idx] / 70, 2)));
        prec[idx] = Math.min(255, Math.round(drop * 2.4));
        humidity = Math.max(2, humidity - drop * (h[idx] > 85 ? 1 : 0.72));
        if (h[idx] > 85) humidity = 0;
      }
    }
  }

  // 3. 河流求解（洼地抬升 + 高程降序汇流）
  const drainH = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const tVal = grid.cells.t[i];
    drainH[i] = h[i] + tVal / 100 + prng() * 0.001;
  }
  // 简化多轮洼地平滑消除死水凹坑
  for (let pass = 0; pass < 18; pass += 1) {
    let changed = false;
    for (let i = 0; i < n; i += 1) {
      if (h[i] < SEA_LEVEL) continue;
      let minNb = Infinity;
      for (const nb of grid.cells.c[i]) {
        if (drainH[nb] < minNb) minNb = drainH[nb];
      }
      if (drainH[i] <= minNb) {
        drainH[i] = minNb + 0.05;
        changed = true;
      }
    }
    if (!changed) break;
  }

  const order = new Uint32Array(n);
  for (let i = 0; i < n; i += 1) order[i] = i;
  order.sort((a, b) => drainH[b] - drainH[a]);

  const flux = new Float32Array(n);
  const nextCell = new Int32Array(n).fill(-1);
  const scaleNorm = Math.pow(Math.max(1000, grid.cellsDesired) / 10000, 0.25);

  for (let k = 0; k < n; k += 1) {
    const i = order[k];
    if (h[i] < SEA_LEVEL) continue;
    flux[i] += prec[i] / scaleNorm;
    let low = -1;
    let lowH = drainH[i];
    for (const nb of grid.cells.c[i]) {
      if (drainH[nb] < lowH) {
        lowH = drainH[nb];
        low = nb;
      }
    }
    if (low >= 0) {
      nextCell[i] = low;
      if (h[low] >= SEA_LEVEL) {
        flux[low] += flux[i];
      }
    }
  }

  const riverCells = new Uint8Array(n);
  const rivers: MapRiverPath[] = [];
  const inMainRiver = new Uint8Array(n);
  const FLUX_THRESHOLD = 36;

  // 从汇流量较大的源头向下游追踪完整河道（按通量降序优先绘制主干流）
  const riverHeads = [...order].filter((i) => h[i] >= SEA_LEVEL && flux[i] >= FLUX_THRESHOLD);
  riverHeads.sort((a, b) => flux[a] - flux[b]);

  for (const head of riverHeads) {
    if (inMainRiver[head]) continue;
    const chain: number[] = [];
    let cur = head;
    let guard = 0;
    while (cur >= 0 && guard < 200) {
      guard += 1;
      chain.push(cur);
      if (h[cur] < SEA_LEVEL || inMainRiver[cur]) break;
      inMainRiver[cur] = 1;
      cur = nextCell[cur];
    }
    if (chain.length < 4) continue;
    for (const cid of chain) {
      if (h[cid] >= SEA_LEVEL) riverCells[cid] = 1;
    }
    const maxFlux = chain.reduce((acc, cid) => Math.max(acc, flux[cid]), 0);
    rivers.push({
      id: `river-${rivers.length + 1}`,
      points: chain.map((cid) => grid.points[cid]),
      width: Math.min(4.2, Math.max(1.1, Math.pow(maxFlux, 0.35) * 0.48)),
    });
  }

  // 4. 生物群系判定
  const biomes = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    if (h[i] < SEA_LEVEL) {
      biomes[i] = 0;
      continue;
    }
    let sumPrec = prec[i] + (riverCells[i] ? Math.max(flux[i] / 10, 2) : 0);
    let cnt = 1;
    for (const nb of grid.cells.c[i]) {
      if (h[nb] >= SEA_LEVEL) {
        sumPrec += prec[nb];
        cnt += 1;
      }
    }
    const moisture = Math.round(4 + sumPrec / cnt);
    biomes[i] = classifyBiome(moisture, temp[i], h[i], riverCells[i] === 1);
  }

  return { biomes, flux, riverCells, rivers };
}
