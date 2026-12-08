import type { GeneratedMapData, MapGenerationConfig } from "../types";
import { computeProceduralMapData } from "./generateProceduralMap";
import { renderTerrainBaseBlob } from "./renderMapCanvas";

export type MapWorkerRequest = {
  id: number;
  config: Partial<MapGenerationConfig>;
};

export type MapWorkerResponse =
  | {
      id: number;
      ok: true;
      data: GeneratedMapData;
      terrainBlob: Blob;
    }
  | {
      id: number;
      ok: true;
      data: GeneratedMapData;
      heightPixels: Uint8Array;
      rasterW: number;
      rasterH: number;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

type WorkerScopeLike = {
  onmessage: ((event: MessageEvent<MapWorkerRequest>) => void) | null;
  postMessage: (message: MapWorkerResponse, transfer?: Transferable[]) => void;
};

const workerScope = self as unknown as WorkerScopeLike;

/** 在后台 Worker 线程中执行地形与行省计算，并优先通过 OffscreenCanvas 直接输出底图 Blob。 */
workerScope.onmessage = async (event: MessageEvent<MapWorkerRequest>) => {
  const { id, config } = event.data;
  try {
    const computed = computeProceduralMapData(config);
    if (typeof OffscreenCanvas !== "undefined") {
      const terrainBlob = await renderTerrainBaseBlob(
        computed.heightPixels,
        computed.rasterW,
        computed.rasterH,
        computed.data.rivers,
        computed.config.width,
        computed.config.height,
      );
      workerScope.postMessage({
        id,
        ok: true,
        data: computed.data,
        terrainBlob,
      });
      return;
    }
    workerScope.postMessage(
      {
        id,
        ok: true,
        data: computed.data,
        heightPixels: computed.heightPixels,
        rasterW: computed.rasterW,
        rasterH: computed.rasterH,
      },
      [computed.heightPixels.buffer],
    );
  } catch (error) {
    workerScope.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
