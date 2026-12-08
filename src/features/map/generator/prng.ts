const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

const SIMPLEX_GRADS: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [1, 0], [-1, 0],
  [0, 1], [0, -1], [0, 1], [0, -1],
];

/** 对任意字符串计算稳定的 32 位 FNV-1a 哈希种子。 */
export function hashStringSeed(seed: string): number {
  let h = 2166136261;
  const text = String(seed || "world-studio");
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

/** 基于主种子与流名称派生独立的子流 32 位种子（FNV-1a + MurmurHash3 终结混洗）。 */
export function deriveStreamSeed(seed: number, name: string): number {
  let h = 2166136261 ^ (seed >>> 0);
  const s = String(name);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) || 1;
}

/** 确定性 Xorshift32 伪随机数生成器。 */
export class Rng {
  private state: number;

  constructor(seed = 1) {
    const s = Number.isFinite(seed) ? seed : 1;
    this.state = (s >>> 0) || 1;
  }

  /** 返回 `[0, 1)` 区间内的均匀分布浮点数。 */
  random(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state / 4294967296;
  }

  /** 返回 `[0, maxExclusive)` 范围内的随机整数。 */
  int(maxExclusive: number): number {
    if (!Number.isFinite(maxExclusive) || maxExclusive <= 0) return 0;
    return Math.floor(this.random() * maxExclusive);
  }
}

/** 根据字符串或数字种子与可选子流名创建纯函数 PRNG，避免劫持全局 `Math.random`。 */
export function createPrng(seed: string | number, stream = "main"): () => number {
  const baseSeed = typeof seed === "number" ? (seed >>> 0) || 1 : hashStringSeed(seed);
  const rng = new Rng(deriveStreamSeed(baseSeed, stream));
  return () => rng.random();
}

/** 创建基于 LCG 洗牌排列表的 2D Value Noise 采样器，用于海岸侵蚀与平滑噪声。 */
export function createNoise2D(seed = 1): (x: number, y: number) => number {
  let s = (seed >>> 0) || 1;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) p[i] = i;
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i += 1) perm[i] = p[i & 255];
  const fade = (t: number) => t * t * (3 - 2 * t);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const valueAt = (xi: number, yi: number) => perm[(perm[xi & 255] + (yi & 255)) & 255] / 255;
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const xf = x - x0;
    const yf = y - y0;
    const u = fade(xf);
    const v = fade(yf);
    const v00 = valueAt(x0, y0);
    const v10 = valueAt(x0 + 1, y0);
    const v01 = valueAt(x0, y0 + 1);
    const v11 = valueAt(x0 + 1, y0 + 1);
    return lerp(lerp(v00, v10, u), lerp(v01, v11, u), v);
  };
}

/** 对 2D Value Noise 执行分形布朗运动叠加，返回 `[0, 1]` 区间值。 */
export function fbm(
  noise2: (x: number, y: number) => number,
  x: number,
  y: number,
  octaves = 3,
  lacunarity = 2,
  gain = 0.5,
): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * noise2(x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/** 创建 2D Simplex 噪声采样器（输出范围约 `[-1, 1]`）。 */
export function createSimplex2D(prng: () => number): (x: number, y: number) => number {
  const permBase = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) permBase[i] = i;
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(prng() * (i + 1));
    const tmp = permBase[i];
    permBase[i] = permBase[j];
    permBase[j] = tmp;
  }
  const perm = new Uint8Array(512);
  const permMod12 = new Uint8Array(512);
  for (let i = 0; i < 512; i += 1) {
    perm[i] = permBase[i & 255];
    permMod12[i] = perm[i] % 12;
  }
  return (x: number, y: number) => {
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;

    let total = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      t0 *= t0;
      const g = SIMPLEX_GRADS[permMod12[ii + perm[jj]]];
      total += t0 * t0 * (g[0] * x0 + g[1] * y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      t1 *= t1;
      const g = SIMPLEX_GRADS[permMod12[ii + i1 + perm[jj + j1]]];
      total += t1 * t1 * (g[0] * x1 + g[1] * y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      t2 *= t2;
      const g = SIMPLEX_GRADS[permMod12[ii + 1 + perm[jj + 1]]];
      total += t2 * t2 * (g[0] * x2 + g[1] * y2);
    }
    return 70 * total;
  };
}

/** 基于 Simplex 噪声构造 `[0, 1]` 归一化多倍频 fBm 函数。 */
export function makeFbm01(
  simplex: (x: number, y: number) => number,
  options: { octaves?: number; lacunarity?: number; gain?: number } = {},
): (x: number, y: number) => number {
  const octaves = options.octaves ?? 5;
  const lacunarity = options.lacunarity ?? 2;
  const gain = options.gain ?? 0.5;
  let amp = 1;
  let ampSum = 0;
  for (let i = 0; i < octaves; i += 1) {
    ampSum += amp;
    amp *= gain;
  }
  const invSum = ampSum > 0 ? 1 / ampSum : 1;
  return (x: number, y: number) => {
    let sum = 0;
    let curAmp = 1;
    let freq = 1;
    for (let i = 0; i < octaves; i += 1) {
      sum += simplex(x * freq, y * freq) * curAmp;
      curAmp *= gain;
      freq *= lacunarity;
    }
    const val = sum * invSum * 0.5 + 0.5;
    return val < 0 ? 0 : val > 1 ? 1 : val;
  };
}

/** 构造二阶 Domain Warping 扭曲后的 Simplex fBm 采样器（输出 `[0, 1]`）。 */
export function makeWarpedFbm01(
  prng: () => number,
  options: { warpStrength?: number; octaves?: number; lacunarity?: number; gain?: number } = {},
): (x: number, y: number) => number {
  const { warpStrength = 0.3, ...rest } = options;
  const base = makeFbm01(createSimplex2D(prng), rest);
  return (x: number, y: number) => {
    const qx = 2 * base(x, y) - 1;
    const qy = 2 * base(x + 5.2, y + 1.3) - 1;
    const rx = 2 * base(x + warpStrength * qx + 1.7, y + warpStrength * qy + 9.2) - 1;
    const ry = 2 * base(x + warpStrength * qx + 8.3, y + warpStrength * qy + 2.8) - 1;
    return base(x + warpStrength * rx, y + warpStrength * ry);
  };
}
