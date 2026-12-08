import type {
  MapProvinceGeometry,
  MapStateRecord,
  ProvinceStageState,
  ProvinceTerrainType,
} from "../types";
import { SEA_LEVEL } from "./heightmap";
import { createPrng } from "./prng";
import type { VoronoiGrid } from "./voronoi";

export const NFW_STATE_PALETTE_HEXES = [
  "#dababf",
  "#fb8072",
  "#80b1d3",
  "#fdb462",
  "#b3de69",
  "#fccde5",
  "#c6b9c1",
  "#bc80bd",
  "#ccebc5",
  "#ffed6f",
  "#8dd3c7",
  "#eb8de7",
  "#EB96E3",
  "#F5E14D",
  "#A7A7FF",
  "#70DB8E",
  "#DBAD7D",
  "#8DCDB2",
  "#63DBE4",
  "#FFA94C",
] as const;

// 对应 0..12 生物群系的 Dijkstra 行军扩展代价表
const NFW_BIOME_COST = [1e9, 1e8, 1e8, 60, 50, 70, 70, 80, 90, 200, 1000, 1e8, 150];

const ZH_STATE_PREFIX = ["北境", "苍穹", "铁冠", "晨曦", "霜语", "金穗", "暮色", "星海", "风蚀", "赤岩", "黑曜", "银湾", "青岭", "东曜", "琥珀", "月汐", "断崖", "长风"];
const ZH_STATE_SUFFIX = ["王国", "帝国", "公国", "联邦", "同盟", "大公领", "城邦联合", "皇朝", "自由领", "神权国"];
const ZH_PROV_A = ["白", "青", "黑", "金", "赤", "霜", "暮", "风", "松", "石", "海", "云", "铁", "雾", "星", "月", "岩", "河"];
const ZH_PROV_B = ["原", "湾", "岭", "谷", "渡", "堡", "野", "泽", "丘", "城", "峡", "港", "坪", "林", "郡", "境"];
const EN_SYLLABLES_A = ["Val", "Kor", "Aethel", "Mor", "Sol", "Eld", "Drak", "Fen", "Thal", "Ost", "Cal", "Bel", "Hal", "Mar", "Nor", "Vyr", "Syr", "Ar"];
const EN_SYLLABLES_B = ["oria", "gard", "haven", "mere", "crest", "land", "mark", "holm", "ford", "wick", "vale", "mont", "spire", "reach", "ia", "an"];
const EN_STATE_TITLE = ["Kingdom of", "Duchy of", "Empire of", "League of", "Republic of", "Marches of"];

class MinHeap<T extends { key: number }> {
  private heap: Array<T & { order: number }> = [];
  private seq = 0;

  get length() {
    return this.heap.length;
  }

  push(item: T) {
    this.heap.push({ ...item, order: this.seq++ });
    let idx = this.heap.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.less(this.heap[idx], this.heap[parent])) {
        [this.heap[idx], this.heap[parent]] = [this.heap[parent], this.heap[idx]];
        idx = parent;
      } else {
        break;
      }
    }
  }

  pop(): T | null {
    if (!this.heap.length) return null;
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length) {
      this.heap[0] = last;
      let idx = 0;
      while (true) {
        const l = idx * 2 + 1;
        const r = l + 1;
        let smallest = idx;
        if (l < this.heap.length && this.less(this.heap[l], this.heap[smallest])) smallest = l;
        if (r < this.heap.length && this.less(this.heap[r], this.heap[smallest])) smallest = r;
        if (smallest === idx) break;
        [this.heap[idx], this.heap[smallest]] = [this.heap[smallest], this.heap[idx]];
        idx = smallest;
      }
    }
    return top;
  }

  private less(a: T & { order: number }, b: T & { order: number }) {
    return a.key < b.key || (a.key === b.key && a.order < b.order);
  }
}

/** 根据预设语言与确定性 PRNG 生成不重复的国家名称。 */
function pickUniqueStateName(prng: () => number, locale: "zh-CN" | "en-US", used: Set<string>): string {
  for (let i = 0; i < 40; i += 1) {
    const candidate = locale === "zh-CN"
      ? `${ZH_STATE_PREFIX[Math.floor(prng() * ZH_STATE_PREFIX.length)]}${ZH_STATE_SUFFIX[Math.floor(prng() * ZH_STATE_SUFFIX.length)]}`
      : `${EN_STATE_TITLE[Math.floor(prng() * EN_STATE_TITLE.length)]} ${EN_SYLLABLES_A[Math.floor(prng() * EN_SYLLABLES_A.length)]}${EN_SYLLABLES_B[Math.floor(prng() * EN_SYLLABLES_B.length)]}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  const fallback = locale === "zh-CN" ? `新邦 ${used.size + 1}` : `Realm ${used.size + 1}`;
  used.add(fallback);
  return fallback;
}

/** 生成不重复的行省及首府名称。 */
function pickUniqueProvinceNames(
  prng: () => number,
  locale: "zh-CN" | "en-US",
  used: Set<string>,
): { name: string; capitalName: string } {
  for (let i = 0; i < 40; i += 1) {
    const a = ZH_PROV_A[Math.floor(prng() * ZH_PROV_A.length)];
    const b = ZH_PROV_B[Math.floor(prng() * ZH_PROV_B.length)];
    const enA = EN_SYLLABLES_A[Math.floor(prng() * EN_SYLLABLES_A.length)];
    const enB = EN_SYLLABLES_B[Math.floor(prng() * EN_SYLLABLES_B.length)];
    const name = locale === "zh-CN" ? `${a}${b}省` : `${enA}${enB}`;
    if (!used.has(name)) {
      used.add(name);
      const capitalName = locale === "zh-CN"
        ? `${a}${b}城`
        : `${enA}haven`;
      return { name, capitalName };
    }
  }
  const idx = used.size + 1;
  const fallback = locale === "zh-CN" ? `第${idx}行省` : `Province ${idx}`;
  used.add(fallback);
  return { name: fallback, capitalName: locale === "zh-CN" ? `${fallback}首府` : `Burg ${idx}` };
}

/** 为共享 Voronoi 边计算确定性 2 层垂直中点偏移的分形折线点列，确保相邻行省边缘完全吻合。 */
function subdivideSharedEdge(
  p1: [number, number],
  p2: [number, number],
  v1: number,
  v2: number,
  fractalScale = 0.34,
): Array<[number, number]> {
  const reversed = v1 > v2;
  const start = reversed ? p2 : p1;
  const end = reversed ? p1 : p2;
  const lowId = reversed ? v2 : v1;
  const highId = reversed ? v1 : v2;

  const subdivide = (a: [number, number], b: [number, number], depth: number, salt: number): Array<[number, number]> => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (depth <= 0 || len < 4) return [a];
    // 确定性哈希
    let h = ((lowId * 73856093) ^ (highId * 19349663) ^ (salt * 83492791)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 2246822507) >>> 0;
    const rand = (h & 0xffff) / 65535 - 0.5;
    const offset = rand * len * fractalScale;
    const nx = -dy / len;
    const ny = dx / len;
    const mid: [number, number] = [
      Math.round(((a[0] + b[0]) / 2 + nx * offset) * 10) / 10,
      Math.round(((a[1] + b[1]) / 2 + ny * offset) * 10) / 10,
    ];
    return [...subdivide(a, mid, depth - 1, salt * 2 + 1), ...subdivide(mid, b, depth - 1, salt * 2 + 2)];
  };

  const pts = [...subdivide(start, end, 2, 1), end];
  if (reversed) pts.reverse();
  return pts;
}

/** 轻微 Ramer-Douglas-Peucker 折线简化，在保留分形锯齿的同时控制路径节点数量。 */
function simplifyClosedRing(ring: Array<[number, number]>, epsilon = 1.2): Array<[number, number]> {
  if (ring.length <= 6) return ring;
  const perpDist = (p: [number, number], a: [number, number], b: [number, number]) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / Math.sqrt(len2);
  };
  const rdp = (pts: Array<[number, number]>): Array<[number, number]> => {
    if (pts.length <= 2) return pts;
    let maxD = 0;
    let index = 0;
    const last = pts.length - 1;
    for (let i = 1; i < last; i += 1) {
      const d = perpDist(pts[i], pts[0], pts[last]);
      if (d > maxD) {
        maxD = d;
        index = i;
      }
    }
    if (maxD > epsilon) {
      const left = rdp(pts.slice(0, index + 1));
      const right = rdp(pts.slice(index));
      return [...left.slice(0, -1), ...right];
    }
    return [pts[0], pts[last]];
  };
  const mid = Math.floor(ring.length / 2);
  const firstHalf = rdp(ring.slice(0, mid + 1));
  const secondHalf = rdp([...ring.slice(mid), ring[0]]);
  const combined = [...firstHalf.slice(0, -1), ...secondHalf.slice(0, -1)];
  return combined.length >= 3 ? combined : ring;
}

/** 根据面积和质心多边形计算几何中心。 */
function computePolygonCentroidAndArea(ring: Array<[number, number]>): { cx: number; cy: number; area: number } {
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  const len = ring.length;
  for (let i = 0; i < len; i += 1) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % len];
    const cross = x0 * y1 - x1 * y0;
    area2 += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  const area = Math.abs(area2) / 2;
  if (Math.abs(area2) < 1e-3) {
    const sx = ring.reduce((acc, p) => acc + p[0], 0) / Math.max(1, len);
    const sy = ring.reduce((acc, p) => acc + p[1], 0) / Math.max(1, len);
    return { cx: sx, cy: sy, area: 1 };
  }
  return {
    cx: Math.round((cx / (3 * area2)) * 10) / 10,
    cy: Math.round((cy / (3 * area2)) * 10) / 10,
    area: Math.round(area),
  };
}

/**
 * 基于 FMS v2 `generateNfwPolitics` 规范生成行省、国家（多源 Dijkstra 扩展 + 飞地清理 + 邻国撞色避让）
 * 并提取带分形锯齿的共享边界闭合环 `MapProvinceGeometry[]`。
 */
export function generatePoliticsAndProvinces(
  grid: VoronoiGrid,
  biomes: Uint8Array,
  seed: string,
  options: {
    stateCount: number;
    averageCellsPerProvince: number;
    locale: "zh-CN" | "en-US";
  },
): {
  provinces: MapProvinceGeometry[];
  states: MapStateRecord[];
  baseProvinces: Record<string, ProvinceStageState>;
} {
  const prng = createPrng(seed, "politics");
  const n = grid.innerCount;
  const h = grid.cells.h;
  const landCells: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (h[i] >= SEA_LEVEL) landCells.push(i);
  }
  if (landCells.length === 0) {
    return { provinces: [], states: [], baseProvinces: {} };
  }

  // 1. 抖动网格采样行省种子点
  const targetProvCount = Math.max(
    Math.min(landCells.length, Math.max(4, options.stateCount * 2)),
    Math.round(landCells.length / Math.max(8, options.averageCellsPerProvince)),
  );
  const step = Math.sqrt((grid.width * grid.height * (landCells.length / n)) / targetProvCount);
  const provSeeds: number[] = [];
  const usedSeedCell = new Set<number>();

  // 快速分桶定位距抖动网格中心最近的陆地 cell
  const bucketsCols = Math.max(1, Math.ceil(grid.width / Math.max(12, step)));
  const bucketsRows = Math.max(1, Math.ceil(grid.height / Math.max(12, step)));
  const cellW = grid.width / bucketsCols;
  const cellH = grid.height / bucketsRows;
  const landBuckets: number[][] = Array.from({ length: bucketsCols * bucketsRows }, () => []);
  for (const cid of landCells) {
    const bx = Math.min(bucketsCols - 1, Math.max(0, Math.floor(grid.points[cid][0] / cellW)));
    const by = Math.min(bucketsRows - 1, Math.max(0, Math.floor(grid.points[cid][1] / cellH)));
    landBuckets[by * bucketsCols + bx].push(cid);
  }

  for (let by = 0; by < bucketsRows; by += 1) {
    for (let bx = 0; bx < bucketsCols; bx += 1) {
      const bucket = landBuckets[by * bucketsCols + bx];
      if (!bucket.length) continue;
      const tx = (bx + 0.25 + prng() * 0.5) * cellW;
      const ty = (by + 0.25 + prng() * 0.5) * cellH;
      let bestCid = -1;
      let bestD2 = Infinity;
      for (const cid of bucket) {
        if (usedSeedCell.has(cid)) continue;
        const dx = grid.points[cid][0] - tx;
        const dy = grid.points[cid][1] - ty;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestCid = cid;
        }
      }
      if (bestCid >= 0) {
        usedSeedCell.add(bestCid);
        provSeeds.push(bestCid);
      }
    }
  }
  if (provSeeds.length === 0) provSeeds.push(landCells[0]);

  // 2. 多源 Dijkstra 扩张行省（只扩张陆地格）
  const cellProv = new Int32Array(n).fill(-1);
  const provCost = new Float64Array(n).fill(Infinity);
  const provHeap = new MinHeap<{ cell: number; prov: number; key: number }>();

  for (let pIdx = 0; pIdx < provSeeds.length; pIdx += 1) {
    const c = provSeeds[pIdx];
    cellProv[c] = pIdx;
    provCost[c] = 0;
    provHeap.push({ cell: c, prov: pIdx, key: 0 });
  }

  while (provHeap.length > 0) {
    const top = provHeap.pop()!;
    if (top.key > provCost[top.cell]) continue;
    for (const nb of grid.cells.c[top.cell]) {
      if (h[nb] < SEA_LEVEL) continue;
      const bCost = NFW_BIOME_COST[biomes[nb]] ?? 70;
      const elevPenalty = h[nb] >= 68 ? 160 : h[nb] >= 46 ? 45 : 15;
      const nextKey = top.key + Math.min(400, bCost * 0.4 + elevPenalty);
      if (nextKey < provCost[nb]) {
        provCost[nb] = nextKey;
        cellProv[nb] = top.prov;
        provHeap.push({ cell: nb, prov: top.prov, key: nextKey });
      }
    }
  }

  // 兜底孤立小岛未覆盖的陆地格：将其归入独立行省
  for (const cid of landCells) {
    if (cellProv[cid] >= 0) continue;
    const pIdx = provSeeds.length;
    provSeeds.push(cid);
    const queue = [cid];
    cellProv[cid] = pIdx;
    for (let q = 0; q < queue.length; q += 1) {
      const cur = queue[q];
      for (const nb of grid.cells.c[cur]) {
        if (h[nb] >= SEA_LEVEL && cellProv[nb] < 0) {
          cellProv[nb] = pIdx;
          queue.push(nb);
        }
      }
    }
  }

  const totalProvRaw = provSeeds.length;

  // 3. 渐缩最小距离选取国家首都并多源 Dijkstra 扩张国家
  const requestedStates = Math.min(options.stateCount, totalProvRaw);
  const capitalProvIndices: number[] = [];
  let minDist = Math.sqrt((grid.width * grid.height) / Math.max(1, requestedStates));
  while (capitalProvIndices.length < requestedStates && minDist > 1) {
    capitalProvIndices.length = 0;
    for (let p = 0; p < totalProvRaw; p += 1) {
      const pt = grid.points[provSeeds[p]];
      const ok = capitalProvIndices.every((cap) => {
        const cpt = grid.points[provSeeds[cap]];
        return Math.hypot(pt[0] - cpt[0], pt[1] - cpt[1]) >= minDist;
      });
      if (ok) {
        capitalProvIndices.push(p);
        if (capitalProvIndices.length === requestedStates) break;
      }
    }
    if (capitalProvIndices.length < requestedStates) minDist /= 1.2;
  }
  if (capitalProvIndices.length < requestedStates) {
    const picked = new Set(capitalProvIndices);
    for (let p = 0; p < totalProvRaw && capitalProvIndices.length < requestedStates; p += 1) {
      if (!picked.has(p)) {
        picked.add(p);
        capitalProvIndices.push(p);
      }
    }
  }

  // 构建行省邻接图，从首都行省扩展至其余行省
  const provNeighborsRaw: Array<Set<number>> = Array.from({ length: totalProvRaw }, () => new Set());
  for (let i = 0; i < n; i += 1) {
    const pi = cellProv[i];
    if (pi < 0) continue;
    for (const nb of grid.cells.c[i]) {
      const pn = cellProv[nb];
      if (pn >= 0 && pn !== pi) {
        provNeighborsRaw[pi].add(pn);
        provNeighborsRaw[pn].add(pi);
      }
    }
  }

  const provState = new Int32Array(totalProvRaw).fill(-1);
  const provStateCost = new Float64Array(totalProvRaw).fill(Infinity);
  const stateHeap = new MinHeap<{ prov: number; state: number; key: number }>();

  for (let sIdx = 0; sIdx < capitalProvIndices.length; sIdx += 1) {
    const pIdx = capitalProvIndices[sIdx];
    provState[pIdx] = sIdx;
    provStateCost[pIdx] = 0;
    stateHeap.push({ prov: pIdx, state: sIdx, key: 0 });
  }

  while (stateHeap.length > 0) {
    const top = stateHeap.pop()!;
    if (top.key > provStateCost[top.prov]) continue;
    for (const nbProv of provNeighborsRaw[top.prov]) {
      const p1 = grid.points[provSeeds[top.prov]];
      const p2 = grid.points[provSeeds[nbProv]];
      const stepCost = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) * (1 + prng() * 0.25);
      const nextKey = top.key + stepCost;
      if (nextKey < provStateCost[nbProv]) {
        provStateCost[nbProv] = nextKey;
        provState[nbProv] = top.state;
        stateHeap.push({ prov: nbProv, state: top.state, key: nextKey });
      }
    }
  }

  // 飞地连通性清理：孤立行省并入邻接最多国
  for (let p = 0; p < totalProvRaw; p += 1) {
    const s = provState[p];
    if (s < 0) continue;
    const sameNeighbor = [...provNeighborsRaw[p]].some((nb) => provState[nb] === s);
    if (!sameNeighbor && provNeighborsRaw[p].size > 0) {
      const counts = new Map<number, number>();
      for (const nb of provNeighborsRaw[p]) {
        const ns = provState[nb];
        if (ns >= 0) counts.set(ns, (counts.get(ns) ?? 0) + 1);
      }
      let bestS = s;
      let bestC = 0;
      for (const [cand, c] of counts) {
        if (c > bestC) {
          bestC = c;
          bestS = cand;
        }
      }
      provState[p] = bestS;
    }
  }

  // 4. 邻国不撞色分配（贪心图着色）
  const stateCount = capitalProvIndices.length;
  const stateNeighbors: Array<Set<number>> = Array.from({ length: stateCount }, () => new Set());
  for (let p = 0; p < totalProvRaw; p += 1) {
    const s1 = provState[p];
    if (s1 < 0) continue;
    for (const nb of provNeighborsRaw[p]) {
      const s2 = provState[nb];
      if (s2 >= 0 && s2 !== s1) {
        stateNeighbors[s1].add(s2);
        stateNeighbors[s2].add(s1);
      }
    }
  }
  const stateColors = new Array<string>(stateCount);
  for (let s = 0; s < stateCount; s += 1) {
    const usedColors = new Set<string>();
    for (const nb of stateNeighbors[s]) {
      if (stateColors[nb]) usedColors.add(stateColors[nb]);
    }
    const chosen = NFW_STATE_PALETTE_HEXES.find((hex) => !usedColors.has(hex))
      ?? NFW_STATE_PALETTE_HEXES[s % NFW_STATE_PALETTE_HEXES.length];
    stateColors[s] = chosen;
  }

  // 5. 提取每个行省的外边界分形轮廓环
  const provCells: number[][] = Array.from({ length: totalProvRaw }, () => []);
  for (let i = 0; i < n; i += 1) {
    const p = cellProv[i];
    if (p >= 0) provCells[p].push(i);
  }

  const usedStateNames = new Set<string>();
  const usedProvNames = new Set<string>();
  const states: MapStateRecord[] = [];
  for (let s = 0; s < stateCount; s += 1) {
    const capProv = capitalProvIndices[s];
    states.push({
      id: `state-${s + 1}`,
      name: pickUniqueStateName(prng, options.locale, usedStateNames),
      color: stateColors[s],
      capitalProvinceId: `prov-${capProv + 1}`,
      description: "",
      linkedEntryId: null,
    });
  }

  const provinces: MapProvinceGeometry[] = [];
  const baseProvinces: Record<string, ProvinceStageState> = {};

  for (let pIdx = 0; pIdx < totalProvRaw; pIdx += 1) {
    const cells = provCells[pIdx];
    if (cells.length === 0) continue;

    // 收集该行省所有细胞的多边形有向边，抵消内部共享边，仅保留外围有向边界边
    const directedEdges = new Map<string, { v1: number; v2: number }>();
    for (const cid of cells) {
      const verts = grid.cells.v[cid];
      for (let k = 0; k < verts.length; k += 1) {
        const v1 = verts[k];
        const v2 = verts[(k + 1) % verts.length];
        if (v1 === v2) continue;
        const revKey = `${v2}:${v1}`;
        if (directedEdges.has(revKey)) {
          directedEdges.delete(revKey);
        } else {
          directedEdges.set(`${v1}:${v2}`, { v1, v2 });
        }
      }
    }

    // 从剩余有向边界边构造邻接表并串联为闭合环
    const outgoing = new Map<number, number[]>();
    for (const { v1, v2 } of directedEdges.values()) {
      const list = outgoing.get(v1);
      if (list) list.push(v2);
      else outgoing.set(v1, [v2]);
    }

    const rings: Array<Array<[number, number]>> = [];
    const consumed = new Set<string>();
    for (const [startV, nexts] of outgoing) {
      for (const nextV of nexts) {
        const firstKey = `${startV}:${nextV}`;
        if (consumed.has(firstKey)) continue;
        const polyPts: Array<[number, number]> = [];
        let curV = startV;
        let nxtV = nextV;
        let guard = 0;
        while (guard < 5000) {
          guard += 1;
          const ek = `${curV}:${nxtV}`;
          if (consumed.has(ek)) break;
          consumed.add(ek);
          const seg = subdivideSharedEdge(
            grid.vertices.p[curV],
            grid.vertices.p[nxtV],
            curV,
            nxtV,
            0.34,
          );
          for (let s = 0; s < seg.length - 1; s += 1) {
            polyPts.push([
              Math.min(grid.width, Math.max(0, seg[s][0])),
              Math.min(grid.height, Math.max(0, seg[s][1])),
            ]);
          }
          curV = nxtV;
          if (curV === startV) break;
          const candidates = outgoing.get(curV);
          if (!candidates || candidates.length === 0) break;
          const unused = candidates.find((cand) => !consumed.has(`${curV}:${cand}`));
          if (unused === undefined) break;
          nxtV = unused;
        }
        const simplified = simplifyClosedRing(polyPts, 1.3);
        if (simplified.length >= 3) rings.push(simplified);
      }
    }

    if (rings.length === 0) continue;
    // 取最大外环计算几何中心与面积
    let primaryMeta = computePolygonCentroidAndArea(rings[0]);
    for (let r = 1; r < rings.length; r += 1) {
      const meta = computePolygonCentroidAndArea(rings[r]);
      if (meta.area > primaryMeta.area) {
        primaryMeta = meta;
      }
    }

    // 统计高程、地形与主导生物群系
    let elevSum = 0;
    const biomeCounts = new Map<number, number>();
    for (const cid of cells) {
      elevSum += h[cid];
      const b = biomes[cid];
      biomeCounts.set(b, (biomeCounts.get(b) ?? 0) + 1);
    }
    const avgElevation = Math.round(elevSum / cells.length);
    let dominantBiome = 6;
    let bestBiomeCount = -1;
    for (const [bId, cnt] of biomeCounts) {
      if (bId > 0 && cnt > bestBiomeCount) {
        bestBiomeCount = cnt;
        dominantBiome = bId;
      }
    }
    const terrain: ProvinceTerrainType = avgElevation >= 62 ? "mountain" : avgElevation >= 40 ? "hill" : "plain";
    const provId = `prov-${pIdx + 1}`;
    const names = pickUniqueProvinceNames(prng, options.locale, usedProvNames);

    provinces.push({
      id: provId,
      name: names.name,
      capitalName: names.capitalName,
      biomeId: dominantBiome,
      avgElevation,
      terrain,
      center: [primaryMeta.cx, primaryMeta.cy],
      rings,
      neighbors: [...provNeighborsRaw[pIdx]].map((nb) => `prov-${nb + 1}`),
      area: primaryMeta.area,
    });

    const ownerIdx = provState[pIdx];
    baseProvinces[provId] = {
      name: names.name,
      capitalName: names.capitalName,
      ownerStateId: ownerIdx >= 0 ? states[ownerIdx].id : null,
      status: "peace",
      contestedWithStateId: null,
      description: "",
      customColor: null,
      linkedEntryIds: [],
    };
  }

  // 清理只存在于被跳过空行省的邻居引用
  const validIds = new Set(provinces.map((p) => p.id));
  for (const prov of provinces) {
    prov.neighbors = prov.neighbors.filter((id) => validIds.has(id) && id !== prov.id);
  }
  for (const state of states) {
    if (state.capitalProvinceId && !validIds.has(state.capitalProvinceId)) {
      const owned = provinces.find((p) => baseProvinces[p.id]?.ownerStateId === state.id);
      state.capitalProvinceId = owned?.id ?? null;
    }
  }

  return { provinces, states, baseProvinces };
}
