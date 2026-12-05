import { describe, expect, it } from "vitest";
import { parseRuicConfig, prepareRuicImport } from "./ruicCardImport";
import { isHolographicCard, remapCardAssets, removeCardAsset, type HolographicCard } from "./holographicCard";

const config = { title: "守夜人", description: "A card", assets: { subject: "./assets/subject.png", background: "./assets/background.png", text: "./assets/text.png" }, parameters: { subjectDepth: 0.4 } };
const pngHeader = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
function file(name: string, content: BlobPart, path?: string) {
  const result = new File([content], name);
  if (path) Object.defineProperty(result, "webkitRelativePath", { value: path });
  return result;
}
const layers = () => ["subject", "background", "text"].map((name) => file(`${name}.png`, pngHeader));

describe("RuiC card import", () => {
  it("reads the upstream config contract, BOM and bounded defaults", () => {
    const parsed = parseRuicConfig(`\uFEFF${JSON.stringify({ ...config, parameters: { foil: 99, subjectScale: 0 } })}`);
    expect(parsed.card.title).toBe("守夜人");
    expect(parsed.card.parameters).toMatchObject({ subjectScale: 0.5, foil: 1, backgroundDepth: -0.25 });
    expect(parsed.paths.subject).toBe("assets/subject.png");
    expect(parsed.card.finish).toBe("pearl");
  });

  it.each(["https://example.com/subject.png", "../subject.png", "/subject.png", "assets/../subject.png", "C:\\subject.png", "data:image/png;base64,abc", "assets/a.png?query=1"])("rejects nonlocal or escaping paths: %s", (subject) => {
    expect(() => parseRuicConfig(JSON.stringify({ ...config, assets: { ...config.assets, subject } }))).toThrow("invalidPath");
  });

  it.each([null, [], { assets: {} }, { ...config, parameters: { foil: "0.5" } }, { ...config, safeArea: { offset: [0] } }])("rejects malformed config %j", (value) => {
    expect(() => parseRuicConfig(JSON.stringify(value))).toThrow("invalidConfig");
  });

  it("imports a flat selection and only referenced layers", async () => {
    const result = await prepareRuicImport([file("card-config.json", JSON.stringify(config)), ...layers(), file("app.bundle.js", "ignored")]);
    expect(Object.keys(result.layers)).toEqual(["background", "subject", "text"]);
    expect(result.layers.subject?.type).toBe("image/png");
  });

  it("resolves paths from the config directory and prefers a project's root over web output", async () => {
    const result = await prepareRuicImport([
      file("card-config.json", JSON.stringify(config), "card/card-config.json"),
      file("card-config.json", "invalid ignored web copy", "card/web/card-config.json"),
      ...["subject", "background", "text"].map((name) => file(`${name}.png`, pngHeader, `card/assets/${name}.png`)),
      file("subject.png", "invalid ignored duplicate", "card/web/assets/subject.png"),
    ]);
    expect(result.card.title).toBe("守夜人");
    expect(await result.layers.subject?.arrayBuffer()).toEqual(pngHeader.buffer);
  });

  it("refuses missing and ambiguous layers, corrupt signatures and unrelated projects", async () => {
    const cfg = file("card-config.json", JSON.stringify(config));
    await expect(prepareRuicImport(layers())).rejects.toThrow("missingConfig");
    await expect(prepareRuicImport([cfg, ...layers().slice(1)])).rejects.toThrow("missingImage");
    await expect(prepareRuicImport([cfg, ...layers(), file("subject.png", pngHeader)])).rejects.toThrow("missingImage");
    await expect(prepareRuicImport([cfg, file("subject.png", "fake"), ...layers().slice(1)])).rejects.toThrow("invalidImage");
    await expect(prepareRuicImport([file("card-config.json", "{}", "a/card-config.json"), file("card-config.json", "{}", "b/card-config.json")])).rejects.toThrow("multipleConfigs");
  });
});

describe("stored card resources", () => {
  const card: HolographicCard = { ...parseRuicConfig(JSON.stringify(config)).card, layers: { subject: "s", background: "b", text: "t", effects: "e" } };
  it("validates persistence, remaps all layers without mutating the source and cleans deleted assets", () => {
    expect(isHolographicCard(card)).toBe(true);
    expect(isHolographicCard({ ...card, parameters: { ...card.parameters, foil: Infinity } })).toBe(false);
    expect(isHolographicCard({ ...card, layers: { subject: "s" } })).toBe(false);
    expect(remapCardAssets(card, (id) => `new-${id}`)?.layers).toEqual({ subject: "new-s", background: "new-b", text: "new-t", effects: "new-e" });
    expect(card.layers.subject).toBe("s");
    expect(removeCardAsset(card, "e")?.layers).toEqual({ subject: "s", background: "b", text: "t" });
    expect(removeCardAsset(card, "s")).toBeUndefined();
    expect(removeCardAsset(card, "unrelated")).toBe(card);
  });
});
