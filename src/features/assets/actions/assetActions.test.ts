import { describe, expect, it } from "vitest";

import { removeEmbeddedAsset } from "./assetActions";
import { createEntryDocument, parseEntryDocument } from "../../entries/utils/entryDocument";
import { getAssetRemovalImpact, getEmbeddedAssetIds, getEntryAssetIds } from "../assetReferences";
import type { ManuscriptNode } from "../../manuscript/types";
import { parseRuicConfig } from "../../entries/ruicCardImport";

describe("asset deletion cleanup", () => {
  it("removes only the matching embedded image block from entry content", () => {
    const content = [
      "<p>Before</p>",
      '<figure data-asset-image="true" data-asset-id="asset-1"><figcaption>One</figcaption></figure>',
      '<figure data-asset-id="asset-2" data-asset-image="true"><figcaption>Two</figcaption></figure>',
      "<p>After</p>",
    ].join("");

    const cleaned = removeEmbeddedAsset(content, "asset-1");

    expect(cleaned).not.toContain("asset-1");
    expect(cleaned).toContain("asset-2");
    expect(cleaned).toContain("<p>Before</p>");
    expect(cleaned).toContain("<p>After</p>");
  });

  it("removes a nested image from both Tiptap content and portable HTML, retaining other prose and images", () => {
    const content = createEntryDocument({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Before", marks: [{ type: "bold" }] }] },
      { type: "blockquote", content: [{ type: "assetImage", attrs: { assetId: "asset-1", alt: "One" } }] },
      { type: "assetImage", attrs: { assetId: "asset-2", alt: "Two" } },
      { type: "paragraph", content: [{ type: "text", text: "After" }] },
    ] });
    const cleaned = removeEmbeddedAsset(content, "asset-1");
    const parsed = parseEntryDocument(cleaned)!;
    expect(cleaned).not.toContain("asset-1");
    expect(getEmbeddedAssetIds(cleaned)).toEqual(new Set(["asset-2"]));
    expect(parsed.html).toContain("<strong>Before</strong>");
    expect(parsed.html).toContain("After");
    expect(removeEmbeddedAsset(content, "unused")).toBe(content);
  });

  it("collects layered cards, regular media and document images as referenced resources", () => {
    const card = parseRuicConfig(JSON.stringify({ assets: { subject: "subject.png", background: "background.png", text: "text.png" } })).card;
    const content = createEntryDocument({ type: "doc", content: [{ type: "assetImage", attrs: { assetId: "embedded" } }] });
    expect(getEntryAssetIds({ content, media: { primaryAssetId: "portrait", bannerAssetId: "banner", galleryAssetIds: ["gallery"], holographicCard: { ...card, layers: { subject: "subject", background: "background", text: "text" } } } })).toEqual(new Set(["embedded", "portrait", "banner", "gallery", "subject", "background", "text"]));
  });

  it("counts every shared manuscript chapter that will be changed, regardless of its originating manuscript", () => {
    const content = createEntryDocument({ type: "doc", content: [{ type: "assetImage", attrs: { assetId: "shared-picture" } }] });
    const nodes = [
      { id: "chapter-a", manuscriptId: "manuscript-created-in-world-a", content },
      { id: "chapter-b", manuscriptId: "manuscript-created-in-world-b", content },
      { id: "chapter-c", manuscriptId: "another-manuscript", content: "No images" },
    ] as ManuscriptNode[];
    expect(getAssetRemovalImpact("shared-picture", [], nodes)).toEqual({ entries: 0, manuscripts: 2, cards: 0 });
  });
});
