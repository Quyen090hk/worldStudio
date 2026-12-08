import type { GeneratedMapData, MapGenerationConfig } from "../types";
import { generateProceduralMap } from "./generateProceduralMap";
import type { MapWorkerResponse } from "./proceduralMap.worker";
import { renderTerrainBaseBlob } from "./renderMapCanvas";

let nextJobId = 1;

/** 创建标准的 AbortError 异常实例，供外部静默识别用户主动取消。 */
function createAbortError() {
  return new DOMException("Aborted", "AbortError");
}

/**
 * 在独立 Web Worker 中执行程序化地图生成管线，支持通过 AbortSignal 中止并立即终止 Worker 线程。
 * 在不支持 Worker 的运行环境（如 Node 测试环境）自动回退到主线程实现。
 */
export async function generateProceduralMapInWorker(
  config: Partial<MapGenerationConfig> = {},
  options?: { signal?: AbortSignal },
): Promise<{ data: GeneratedMapData; terrainBlob: Blob }> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  if (typeof Worker === "undefined") {
    const result = await generateProceduralMap(config);
    if (signal?.aborted) {
      throw createAbortError();
    }
    return { data: result.data, terrainBlob: result.terrainBlob };
  }

  const jobId = nextJobId++;
  const worker = new Worker(new URL("./proceduralMap.worker.ts", import.meta.url), {
    type: "module",
  });

  const payload = await new Promise<Extract<MapWorkerResponse, { ok: true }>>((resolve, reject) => {
    let settled = false;

    /** 清理监听器并终止一次性 Worker 实例。 */
    function cleanup() {
      signal?.removeEventListener("abort", handleAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    }

    /** 处理外部取消信号，立即销毁 Worker 并以 AbortError 拒绝。 */
    function handleAbort() {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    }

    signal?.addEventListener("abort", handleAbort, { once: true });

    worker.onmessage = (event: MessageEvent<MapWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.id !== jobId || settled) return;
      settled = true;
      cleanup();
      if (msg.ok) {
        resolve(msg);
      } else {
        reject(new Error(msg.error || "Failed to generate map in worker."));
      }
    };

    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(event.message || "Map generation worker crashed."));
    };

    worker.postMessage({ id: jobId, config });
  });

  if (signal?.aborted) {
    throw createAbortError();
  }

  if ("terrainBlob" in payload) {
    return { data: payload.data, terrainBlob: payload.terrainBlob };
  }

  const terrainBlob = await renderTerrainBaseBlob(
    payload.heightPixels,
    payload.rasterW,
    payload.rasterH,
    payload.data.rivers,
    payload.data.width,
    payload.data.height,
  );
  if (signal?.aborted) {
    throw createAbortError();
  }
  return { data: payload.data, terrainBlob };
}
