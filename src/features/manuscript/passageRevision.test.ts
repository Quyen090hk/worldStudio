import { describe, expect, it } from "vitest";
import { createEntryDocument, parseEntryDocument } from "../entries/utils/entryDocument";
import { isCreativePassages } from "./creativeRun";
import { mergePassages, parsePassageResponse, selectedPassages } from "./passageRevision";

const baseline = createEntryDocument({ type: "doc", content: [
  { type: "paragraph", content: [{ type: "text", text: "Same text.", marks: [{ type: "bold" }, { type: "underline" }] }] },
  { type: "paragraph", content: [{ type: "text", text: "Change this paragraph." }] },
  { type: "assetImage", attrs: { assetId: "harbor", alt: "Harbor" } },
  { type: "paragraph", content: [{ type: "text", text: "Same text.", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }] },
  { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "Change the quote." }] }] },
] });

describe("selected manuscript passages", () => {
  it("replaces nonadjacent selected blocks and retains unselected rich text and images exactly", () => {
    const original = parseEntryDocument(baseline)!.document.content!;
    const result = parseEntryDocument(mergePassages(baseline, [{ index: 4, markdown: "> A new quote." }, { index: 1, markdown: "First replacement.\n\nSecond replacement." }]))!.document.content!;
    expect(result[0]).toEqual(original[0]);
    expect(result[3]).toEqual(original[2]);
    expect(result[4]).toEqual(original[3]);
    expect(result[1].content?.[0].text).toBe("First replacement.");
    expect(result[2].content?.[0].text).toBe("Second replacement.");
    expect(result[5].type).toBe("blockquote");
  });

  it("preserves unchanged selected formatting and permits deletion within the selected scope", () => {
    const original = parseEntryDocument(baseline)!.document.content!;
    const selection = selectedPassages(baseline, [0, 0, 1]);
    expect(selection.map(({ index }) => index)).toEqual([0, 1]);
    const result = parseEntryDocument(mergePassages(baseline, [selection[0], { index: 1, markdown: "" }]))!.document.content!;
    expect(result).toEqual([original[0], ...original.slice(2)]);
  });
  it("preserves generated Markdown formatting within a replaced passage", () => {
    const result = parseEntryDocument(mergePassages(baseline, [{ index: 1, markdown: "A **new** paragraph with *emphasis*." }]))!.document.content!;
    expect(result[1].content?.find((node) => node.text === "new")?.marks).toEqual([{ type: "bold" }]);
    expect(result[1].content?.find((node) => node.text === "emphasis")?.marks).toEqual([{ type: "italic" }]);
    expect(result[2]).toEqual(parseEntryDocument(baseline)!.document.content![2]);
  });

  it("rejects model output that adds, duplicates, omits or substitutes passage indices", () => {
    const originals = selectedPassages(baseline, [1, 4]);
    const response = [{ index: 4, markdown: "Last." }, { index: 1, markdown: "First." }];
    expect(parsePassageResponse(`\`\`\`json\n${JSON.stringify({ passages: response })}\n\`\`\``, originals).map(({ index }) => index)).toEqual([1, 4]);
    for (const passages of [response.slice(1), [...response, { index: 0, markdown: "Unsafe" }], [response[0], response[0]], [{ index: 0, markdown: "Wrong" }, response[1]]]) {
      expect(() => parsePassageResponse(JSON.stringify({ passages }), originals)).toThrow();
    }
    expect(() => mergePassages(baseline, [{ index: 99, markdown: "Unsafe" }])).toThrow();
    expect(() => selectedPassages(baseline, [2])).toThrow();
    expect(isCreativePassages([{ index: 1, markdown: "a".repeat(40_001) }])).toBe(false);
  });
});
