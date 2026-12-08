import type { GeneratedMapData, MapGenerationConfig, MapTemplateId } from "../types";
import { computeClimateRiversAndBiomes, markupCoastAndFeatures } from "./climateBiomesRivers";
import { generateHeightfield, MORPHOLOGY_PRESETS, rasterizeAndErodeCoastline } from "./heightmap";
import { generatePoliticsAndProvinces } from "./politics";
import { renderSnapshotThumbnailDataUrl, renderTerrainBaseBlob } from "./renderMapCanvas";
import { generateVoronoiGrid } from "./voronoi";

export const DEFAULT_MAP_GENERATION_CONFIG: MapGenerationConfig = {
  seed: "aethelgard-01",
  template: "continents",
  heightSource: "hybrid",
  width: 1600,
  height: 900,
  cellsDesired: 2400,
  landRatio: 0.38,
  continentScale: 1,
  warpStrength: 1,
  edgeSea: 0.35,
  islands: 1,
  coastErosionAmp: 36,
  stateCount: 7,
  averageCellsPerProvince: 34,
  temperatureOffset: 0,
  precipitation: 100,
  locale: "zh-CN",
};

/** 返回指定地貌预设对应的推荐陆地占比。 */
export function defaultLandRatioForTemplate(template: MapTemplateId): number {
  return MORPHOLOGY_PRESETS[template].landRatio;
}

/**
 * 仅执行纯计算的程序化地图生成阶段（无 Canvas 渲染），供 Web Worker 与主线程共享调用。
 */
export function computeProceduralMapData(
  partialConfig: Partial<MapGenerationConfig> = {},
): {
  config: MapGenerationConfig;
  data: GeneratedMapData;
  heightPixels: Uint8Array;
  rasterW: number;
  rasterH: number;
} {
  const config: MapGenerationConfig = {
    ...DEFAULT_MAP_GENERATION_CONFIG,
    ...partialConfig,
  };

  // 1. 生成含外围边界哨兵点的抖动 Voronoi 基网格
  const grid = generateVoronoiGrid(config.seed, config.width, config.height, config.cellsDesired);

  // 2. 生成 NFW 连续高度场 (hybrid / noise / structured)
  generateHeightfield(grid, config.seed, config.template, config.heightSource, {
    landRatio: config.landRatio,
    continentScale: config.continentScale,
    warpMul: config.warpStrength,
    edgeSea: config.edgeSea,
    islands: config.islands,
  });

  // 3. 像素级海岸线 FBM 侵蚀、形态学去噪并均值回写 grid.cells.h
  const rasterW = Math.min(800, Math.round(config.width / 2));
  const rasterH = Math.min(450, Math.round(config.height / 2));
  const { heightPixels } = rasterizeAndErodeCoastline(
    grid,
    config.seed,
    rasterW,
    rasterH,
    config.coastErosionAmp,
  );

  // 4. 海岸距离场、气候、河道与生物群系
  markupCoastAndFeatures(grid);
  const { biomes, rivers } = computeClimateRiversAndBiomes(grid, config.seed, {
    temperatureOffset: config.temperatureOffset,
    precipitation: config.precipitation,
  });

  // 5. NFW 政治行省划分与分形共享边界闭合环提取
  const { provinces, states, baseProvinces } = generatePoliticsAndProvinces(
    grid,
    biomes,
    config.seed,
    {
      stateCount: config.stateCount,
      averageCellsPerProvince: config.averageCellsPerProvince,
      locale: config.locale,
    },
  );

  const data: GeneratedMapData = {
    config,
    width: config.width,
    height: config.height,
    provinces,
    rivers,
    baseStates: states,
    baseProvinces,
    baseWars: [],
  };

  return { config, data, heightPixels, rasterW, rasterH };
}

/**
 * 端到端执行程序化小说地图生成管线（无模拟运行）：
 * Voronoi 基网格 -> NFW 高度场 -> 海岸线 FBM 侵蚀与均值回写 -> 气候/河流/群系 -> NFW 政治行省与分形轮廓 -> 地形底图渲染。
 */
export async function generateProceduralMap(
  partialConfig: Partial<MapGenerationConfig> = {},
): Promise<{
  data: GeneratedMapData;
  terrainBlob: Blob;
  initialPreviewDataUrl: string | null;
}> {
  const { config, data, heightPixels, rasterW, rasterH } = computeProceduralMapData(partialConfig);

  // 6. 渲染地形阴影底图与初始预览缩略图
  const terrainBlob = await renderTerrainBaseBlob(
    heightPixels,
    rasterW,
    rasterH,
    data.rivers,
    config.width,
    config.height,
  );
  const initialPreviewDataUrl = renderSnapshotThumbnailDataUrl(
    data,
    data.baseStates,
    data.baseProvinces,
    null,
    "hybrid",
  );

  return { data, terrainBlob, initialPreviewDataUrl };
}
