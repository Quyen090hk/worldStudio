import { createPrng } from "./prng";

export type VoronoiGrid = {
  width: number;
  height: number;
  spacing: number;
  cellsDesired: number;
  cellsX: number;
  cellsY: number;
  points: Array<[number, number]>;
  innerCount: number;
  cells: {
    i: Uint32Array;
    v: number[][];
    c: number[][];
    b: Uint8Array;
    h: Uint8Array;
    t: Int8Array;
    f: Uint16Array;
    temp: Int8Array;
    prec: Uint8Array;
  };
  vertices: {
    p: Array<[number, number]>;
  };
};

/** 四舍五入到指定小数位。 */
function roundDecimals(value: number, decimals = 2): number {
  const scale = 10 ** decimals;
  return Math.round(value * scale) / scale;
}

/** 计算给定三点构成的三角形外接圆圆心与半径平方；共线时返回 null。 */
function circumcircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): { ux: number; uy: number; r2: number } | null {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const dx = ax - ux;
  const dy = ay - uy;
  return { ux, uy, r2: dx * dx + dy * dy };
}

/** 使用行列局部行走定位 + Bowyer-Watson 增量构建平面点集的 Delaunay 三角剖分。 */
function triangulateBowyerWatson(allPoints: Array<[number, number]>, width: number, height: number) {
  const n = allPoints.length;
  const margin = Math.max(width, height) * 4;
  // 追加 3 个覆盖全画布及哨兵点的超三角形顶点
  const pts: Array<[number, number]> = [
    ...allPoints,
    [-margin, -margin],
    [width + margin * 3, -margin],
    [-margin, height + margin * 3],
  ];

  // 扁平化三角形存储以控制内存与加速遍历
  const triA: number[] = [n];
  const triB: number[] = [n + 1];
  const triC: number[] = [n + 2];
  const triAdjA: number[] = [-1]; // 对边 (B, C) 的邻接三角形索引
  const triAdjB: number[] = [-1]; // 对边 (C, A)
  const triAdjC: number[] = [-1]; // 对边 (A, B)
  const triUx: number[] = [];
  const triUy: number[] = [];
  const triR2: number[] = [];

  const updateCircle = (t: number) => {
    const a = pts[triA[t]];
    const b = pts[triB[t]];
    const c = pts[triC[t]];
    const cc = circumcircle(a[0], a[1], b[0], b[1], c[0], c[1]);
    if (cc) {
      triUx[t] = cc.ux;
      triUy[t] = cc.uy;
      triR2[t] = cc.r2;
    } else {
      triUx[t] = (a[0] + b[0] + c[0]) / 3;
      triUy[t] = (a[1] + b[1] + c[1]) / 3;
      triR2[t] = 1e18;
    }
  };
  updateCircle(0);
  let deadFlags = new Uint8Array(Math.max(1024, n * 4));
  let seenFlags = new Uint8Array(Math.max(1024, n * 4));

  const ensureAuxCapacity = (len: number) => {
    if (len <= deadFlags.length) return;
    const nextSize = Math.max(deadFlags.length * 2, len + 1024);
    const nextDead = new Uint8Array(nextSize);
    nextDead.set(deadFlags);
    deadFlags = nextDead;
    const nextSeen = new Uint8Array(nextSize);
    nextSeen.set(seenFlags);
    seenFlags = nextSeen;
  };

  // 保证逆时针方向以便定向行走
  const orient2d = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
    (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (
    orient2d(
      pts[triA[0]][0],
      pts[triA[0]][1],
      pts[triB[0]][0],
      pts[triB[0]][1],
      pts[triC[0]][0],
      pts[triC[0]][1],
    ) < 0
  ) {
    const tmp = triB[0];
    triB[0] = triC[0];
    triC[0] = tmp;
  }

  let hintTri = 0;

  /** 从当前活跃三角形向目标点定向行走定位包含该点的三角形。 */
  const locateTriangle = (px: number, py: number): number => {
    let cur = hintTri;
    if (deadFlags[cur]) {
      for (let t = triA.length - 1; t >= 0; t -= 1) {
        if (!deadFlags[t]) {
          cur = t;
          break;
        }
      }
    }
    for (let steps = 0; steps < triA.length + 16; steps += 1) {
      const a = pts[triA[cur]];
      const b = pts[triB[cur]];
      const c = pts[triC[cur]];
      if (orient2d(b[0], b[1], c[0], c[1], px, py) < -1e-9 && triAdjA[cur] >= 0) {
        cur = triAdjA[cur];
        continue;
      }
      if (orient2d(c[0], c[1], a[0], a[1], px, py) < -1e-9 && triAdjB[cur] >= 0) {
        cur = triAdjB[cur];
        continue;
      }
      if (orient2d(a[0], a[1], b[0], b[1], px, py) < -1e-9 && triAdjC[cur] >= 0) {
        cur = triAdjC[cur];
        continue;
      }
      return cur;
    }
    // 兜底线性扫描：仅在极端退化情形触发
    for (let t = triA.length - 1; t >= 0; t -= 1) {
      if (deadFlags[t]) continue;
      const dx = px - triUx[t];
      const dy = py - triUy[t];
      if (dx * dx + dy * dy <= triR2[t] + 1e-6) return t;
    }
    return cur;
  };

  /** 给定三角形及一条边，找到面向外部的邻接三角形中对应公共边的邻接槽位。 */
  const replaceNeighbor = (tri: number, oldNeighbor: number, newNeighbor: number) => {
    if (tri < 0) return;
    if (triAdjA[tri] === oldNeighbor) triAdjA[tri] = newNeighbor;
    else if (triAdjB[tri] === oldNeighbor) triAdjB[tri] = newNeighbor;
    else if (triAdjC[tri] === oldNeighbor) triAdjC[tri] = newNeighbor;
  };

  const inCircle = (t: number, px: number, py: number) => {
    const dx = px - triUx[t];
    const dy = py - triUy[t];
    return dx * dx + dy * dy <= triR2[t] * (1 + 1e-10) + 1e-9;
  };

  const cavityQueue: number[] = [];
  const seenList: number[] = [];
  const boundaryEdges: Array<{ u: number; v: number; outsideTri: number; newTri: number }> = [];

  for (let pIdx = 0; pIdx < n; pIdx += 1) {
    const [px, py] = pts[pIdx];
    let startTri = locateTriangle(px, py);
    if (!inCircle(startTri, px, py)) {
      // 极少数临界情况搜索外接圆命中的三角形
      for (let t = triA.length - 1; t >= 0; t -= 1) {
        if (!deadFlags[t] && inCircle(t, px, py)) {
          startTri = t;
          break;
        }
      }
    }

    cavityQueue.length = 0;
    seenList.length = 0;
    boundaryEdges.length = 0;

    cavityQueue.push(startTri);
    seenFlags[startTri] = 1;
    seenList.push(startTri);
    deadFlags[startTri] = 1;

    for (let q = 0; q < cavityQueue.length; q += 1) {
      const t = cavityQueue[q];
      const edges: Array<[number, number, number]> = [
        [triB[t], triC[t], triAdjA[t]],
        [triC[t], triA[t], triAdjB[t]],
        [triA[t], triB[t], triAdjC[t]],
      ];
      for (let e = 0; e < 3; e += 1) {
        const [u, v, nb] = edges[e];
        if (nb >= 0 && !deadFlags[nb] && inCircle(nb, px, py)) {
          deadFlags[nb] = 1;
          if (!seenFlags[nb]) {
            seenFlags[nb] = 1;
            seenList.push(nb);
          }
          cavityQueue.push(nb);
        } else if (nb < 0 || !deadFlags[nb]) {
          boundaryEdges.push({ u, v, outsideTri: nb, newTri: -1 });
        }
      }
    }

    for (const s of seenList) seenFlags[s] = 0;

    ensureAuxCapacity(triA.length + boundaryEdges.length + 2);
    const createdTris: number[] = [];
    const edgeByKey = new Map<string, number>();

    for (let b = 0; b < boundaryEdges.length; b += 1) {
      const edge = boundaryEdges[b];
      const nt = triA.length;
      // 保持 (u, v, pIdx) 为逆时针序
      let a = edge.u;
      let bb = edge.v;
      const c = pIdx;
      if (orient2d(pts[a][0], pts[a][1], pts[bb][0], pts[bb][1], pts[c][0], pts[c][1]) < 0) {
        const tmp = a;
        a = bb;
        bb = tmp;
      }
      triA.push(a);
      triB.push(bb);
      triC.push(c);
      // c=pIdx 的对边是 (a, bb) -> outsideTri
      triAdjA.push(-1);
      triAdjB.push(-1);
      triAdjC.push(edge.outsideTri);
      updateCircle(nt);

      if (edge.outsideTri >= 0) {
        // 找到在 cavity 中对应 outsideTri 的旧三角形并替换邻接
        for (const oldT of cavityQueue) {
          replaceNeighbor(edge.outsideTri, oldT, nt);
        }
      }

      edge.newTri = nt;
      createdTris.push(nt);
      // 注册两条内部新边 (b, c) 和 (c, a) 的无向键
      const k1 = bb < c ? `${bb}:${c}` : `${c}:${bb}`;
      const prev1 = edgeByKey.get(k1);
      if (prev1 !== undefined) {
        triAdjA[nt] = prev1;
        if (triAdjA[prev1] === -1 && ((triB[prev1] === bb && triC[prev1] === c) || (triB[prev1] === c && triC[prev1] === bb))) {
          triAdjA[prev1] = nt;
        } else {
          triAdjB[prev1] = nt;
        }
      } else {
        edgeByKey.set(k1, nt);
      }

      const k2 = c < a ? `${c}:${a}` : `${a}:${c}`;
      const prev2 = edgeByKey.get(k2);
      if (prev2 !== undefined) {
        triAdjB[nt] = prev2;
        if (triAdjB[prev2] === -1 && ((triC[prev2] === c && triA[prev2] === a) || (triC[prev2] === a && triA[prev2] === c))) {
          triAdjB[prev2] = nt;
        } else {
          triAdjA[prev2] = nt;
        }
      } else {
        edgeByKey.set(k2, nt);
      }
    }

    if (createdTris.length > 0) {
      hintTri = createdTris[0];
    }
  }

  // 收集不包含超三角形顶点的有效三角形
  const activeTris: number[] = [];
  const triToVertex = new Int32Array(triA.length).fill(-1);
  const verticesP: Array<[number, number]> = [];
  for (let t = 0; t < triA.length; t += 1) {
    if (deadFlags[t]) continue;
    if (triA[t] >= n || triB[t] >= n || triC[t] >= n) continue;
    triToVertex[t] = verticesP.length;
    verticesP.push([roundDecimals(triUx[t], 2), roundDecimals(triUy[t], 2)]);
    activeTris.push(t);
  }

  return {
    triA,
    triB,
    triC,
    activeTris,
    triToVertex,
    verticesP,
  };
}

/** 生成与 FMS v2 `generateGrid` 规格一致的抖动 Voronoi 基网格（含外围边界哨兵点）。 */
export function generateVoronoiGrid(
  seed: string,
  width: number,
  height: number,
  cellsDesired: number,
): VoronoiGrid {
  const prng = createPrng(seed, "grid");
  const spacing = roundDecimals(Math.sqrt((width * height) / Math.max(100, cellsDesired)), 2);
  const cellsX = Math.max(4, Math.floor((width + 0.5 * spacing - 1e-10) / spacing));
  const cellsY = Math.max(4, Math.floor((height + 0.5 * spacing - 1e-10) / spacing));

  const half = spacing / 2;
  const jitterRadius = 0.9 * half;
  const innerPoints: Array<[number, number]> = [];
  for (let y = half; y < height - 1e-6; y += spacing) {
    for (let x = half; x < width - 1e-6; x += spacing) {
      const px = Math.min(width, Math.max(0, roundDecimals(x + prng() * 2 * jitterRadius - jitterRadius, 2)));
      const py = Math.min(height, Math.max(0, roundDecimals(y + prng() * 2 * jitterRadius - jitterRadius, 2)));
      innerPoints.push([px, py]);
    }
  }

  const innerCount = innerPoints.length;
  // 在 [-spacing, width + spacing] × [-spacing, height + spacing] 四边布设哨兵点防止无限射线
  const boundaryPoints: Array<[number, number]> = [];
  const stepB = spacing * 2;
  for (let x = -spacing; x <= width + spacing; x += stepB) {
    boundaryPoints.push([roundDecimals(x, 2), roundDecimals(-spacing, 2)]);
    boundaryPoints.push([roundDecimals(x, 2), roundDecimals(height + spacing, 2)]);
  }
  for (let y = spacing; y < height; y += stepB) {
    boundaryPoints.push([roundDecimals(-spacing, 2), roundDecimals(y, 2)]);
    boundaryPoints.push([roundDecimals(width + spacing, 2), roundDecimals(y, 2)]);
  }

  const allPoints = [...innerPoints, ...boundaryPoints];
  const { triA, triB, triC, activeTris, triToVertex, verticesP } = triangulateBowyerWatson(
    allPoints,
    width,
    height,
  );

  // 对每个内部点收集所属三角形与直接邻居
  const incidentTris: number[][] = Array.from({ length: innerCount }, () => []);
  const neighborSets: Array<Set<number>> = Array.from({ length: innerCount }, () => new Set());

  for (const t of activeTris) {
    const a = triA[t];
    const b = triB[t];
    const c = triC[t];
    const vIdx = triToVertex[t];
    if (a < innerCount) incidentTris[a].push(vIdx);
    if (b < innerCount) incidentTris[b].push(vIdx);
    if (c < innerCount) incidentTris[c].push(vIdx);

    const pairs: Array<[number, number]> = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of pairs) {
      if (u < innerCount && v < innerCount) {
        neighborSets[u].add(v);
        neighborSets[v].add(u);
      }
    }
  }

  const cellsV: number[][] = new Array(innerCount);
  const cellsC: number[][] = new Array(innerCount);
  const cellsB = new Uint8Array(innerCount);
  const cellsI = new Uint32Array(innerCount);

  for (let i = 0; i < innerCount; i += 1) {
    cellsI[i] = i;
    const [cx, cy] = innerPoints[i];
    const verts = incidentTris[i];
    verts.sort((v1, v2) => {
      const a1 = Math.atan2(verticesP[v1][1] - cy, verticesP[v1][0] - cx);
      const a2 = Math.atan2(verticesP[v2][1] - cy, verticesP[v2][0] - cx);
      return a1 - a2;
    });
    cellsV[i] = verts;
    const neighbors = [...neighborSets[i]];
    cellsC[i] = neighbors;
    if (verts.length > neighbors.length || cx < spacing * 1.2 || cy < spacing * 1.2 || cx > width - spacing * 1.2 || cy > height - spacing * 1.2) {
      cellsB[i] = 1;
    }
  }

  return {
    width,
    height,
    spacing,
    cellsDesired,
    cellsX,
    cellsY,
    points: innerPoints,
    innerCount,
    cells: {
      i: cellsI,
      v: cellsV,
      c: cellsC,
      b: cellsB,
      h: new Uint8Array(innerCount),
      t: new Int8Array(innerCount),
      f: new Uint16Array(innerCount),
      temp: new Int8Array(innerCount),
      prec: new Uint8Array(innerCount),
    },
    vertices: {
      p: verticesP,
    },
  };
}
