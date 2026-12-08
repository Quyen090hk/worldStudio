import { describe, expect, it } from "vitest";
import { classifyBiome } from "./climateBiomesRivers";
import { generateProceduralMap } from "./generateProceduralMap";
import { generateProceduralMapInWorker } from "./runMapGeneratorWorker";
import { SEA_LEVEL } from "./heightmap";
import type { HeightSourceId, MapTemplateId } from "../types";

describe("generateProceduralMap", () => {
  it("produces deterministic output for the same seed and config", async () => {
    const first = await generateProceduralMap({
      seed: "deterministic-42",
      template: "continents",
      heightSource: "hybrid",
      cellsDesired: 900,
      stateCount: 5,
      averageCellsPerProvince: 28,
      locale: "zh-CN",
    });
    const second = await generateProceduralMap({
      seed: "deterministic-42",
      template: "continents",
      heightSource: "hybrid",
      cellsDesired: 900,
      stateCount: 5,
      averageCellsPerProvince: 28,
      locale: "zh-CN",
    });

    expect(first.data.provinces.length).toBeGreaterThan(4);
    expect(first.data.provinces).toEqual(second.data.provinces);
    expect(first.data.baseStates).toEqual(second.data.baseStates);
    expect(first.data.baseProvinces).toEqual(second.data.baseProvinces);
  });

  it("generates valid land provinces, symmetric neighbors, and bounded rings across templates and engines", async () => {
    const templates: MapTemplateId[] = ["continents", "pangea", "archipelago", "drowned", "island"];
    const engines: HeightSourceId[] = ["hybrid", "noise", "structured"];

    for (let i = 0; i < templates.length; i += 1) {
      const template = templates[i];
      const heightSource = engines[i % engines.length];
      const { data } = await generateProceduralMap({
        seed: `suite-${template}-${heightSource}`,
        template,
        heightSource,
        cellsDesired: 650,
        stateCount: 4,
        averageCellsPerProvince: 26,
        locale: "en-US",
      });

      expect(data.provinces.length).toBeGreaterThan(0);
      expect(data.baseStates.length).toBeGreaterThan(0);

      const provMap = new Map(data.provinces.map((p) => [p.id, p]));
      for (const prov of data.provinces) {
        expect(prov.avgElevation).toBeGreaterThanOrEqual(SEA_LEVEL);
        expect(prov.rings.length).toBeGreaterThan(0);
        for (const ring of prov.rings) {
          expect(ring.length).toBeGreaterThanOrEqual(3);
          for (const [x, y] of ring) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(data.width);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(data.height);
          }
        }
        for (const nbId of prov.neighbors) {
          const nb = provMap.get(nbId);
          expect(nb).toBeDefined();
          expect(nb?.neighbors).toContain(prov.id);
        }
      }
    }
  });

  it("respects SEA_LEVEL=20 and climate rules in classifyBiome", () => {
    expect(classifyBiome(20, 15, 19, false)).toBe(0);
    expect(classifyBiome(20, -10, 20, false)).toBe(11);
    expect(classifyBiome(4, 30, 25, false)).toBe(1);
    expect(classifyBiome(16, 15, 30, true)).toBeGreaterThan(0);
  });

  it("supports worker fallback generation and aborts cleanly via AbortSignal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      generateProceduralMapInWorker({ seed: "aborted-seed", cellsDesired: 600 }, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });

    const generated = await generateProceduralMapInWorker({
      seed: "worker-fallback-42",
      cellsDesired: 650,
      stateCount: 4,
      averageCellsPerProvince: 26,
      locale: "zh-CN",
    });
    expect(generated.data.provinces.length).toBeGreaterThan(0);
    expect(generated.terrainBlob.size).toBeGreaterThan(0);
  });
});
