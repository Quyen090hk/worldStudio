import { describe, expect, it } from "vitest";
import { createEntryDocument, entryContentToMarkdown, parseEntryDocument } from "../entries/utils/entryDocument";
import { mergeSelection, selectedText, selectionMatchesBaseline, selectionReplacementDocument } from "./selectionRevision";

describe("exact manuscript selections", () => {
  const content = createEntryDocument({ type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "Before ", marks: [{ type: "bold" }] }, { type: "text", text: "old words" }, { type: "text", text: " after.", marks: [{ type: "underline" }] }] },
    { type: "assetImage", attrs: { assetId: "harbor", alt: "Harbor" } },
    { type: "paragraph", content: [{ type: "text", text: "Keep this paragraph." }] },
  ] });

  it("replaces part of a sentence, retaining surrounding marks, images and other paragraphs", () => {
    const selection = { from: 8, to: 17, content };
    expect(selectedText(selection)).toBe("old words");
    expect(selectionMatchesBaseline(selection, content)).toBe(true);
    expect(selectionMatchesBaseline(selection, "Other paragraph")).toBe(false);
    const result = parseEntryDocument(mergeSelection(selection, "new words"))!.document.content!;
    const original = parseEntryDocument(content)!.document.content!;
    expect(result.slice(1)).toEqual(original.slice(1));
    expect(result[0].content?.[0]).toEqual(original[0].content?.[0]);
    expect(result[0].content?.at(-1)).toEqual(original[0].content?.at(-1));
    expect(entryContentToMarkdown(createEntryDocument({ type: "doc", content: result }))).toContain("new words after.");
  });

  it("replaces across paragraphs without changing either unselected edge", () => {
    const document = createEntryDocument({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Prefix selected one" }] },
      { type: "paragraph", content: [{ type: "text", text: "selected two suffix" }] },
    ] });
    const result = entryContentToMarkdown(mergeSelection({ from: 8, to: 34, content: document }, "new first\n\nnew second"));
    expect(result).toBe("Prefix new first\n\nnew second suffix\n");
  });

  it("rejects invalid ranges and allows selected text to be removed", () => {
    expect(() => mergeSelection({ from: 8, to: 999, content }, "Unsafe")).toThrow();
    expect(() => mergeSelection({ from: 8, to: 8, content }, "Unsafe")).toThrow();
    expect(entryContentToMarkdown(mergeSelection({ from: 8, to: 17, content }, ""))).toContain("Before ** after.");
  });

  it("retains uniform selection formatting for plain replacements", () => {
    expect(parseEntryDocument(selectionReplacementDocument({ from: 1, to: 7, content }, "New"))!.document.content![0].content?.[0].marks).toEqual([{ type: "bold" }]);
    const result = parseEntryDocument(mergeSelection({ from: 1, to: 7, content }, "New"))!.document.content![0];
    expect(result.content?.[0]).toMatchObject({ text: "New ", marks: [{ type: "bold" }] });
    const explicit = parseEntryDocument(mergeSelection({ from: 1, to: 7, content }, "*New*"))!.document.content![0];
    expect(explicit.content?.[0]).toMatchObject({ text: "New", marks: [{ type: "italic" }] });
  });

  it("keeps word separators included in a partial selection", () => {
    expect(entryContentToMarkdown(mergeSelection({ from: 7, to: 18, content }, "new words"))).toContain("new words after.");
    const plain = createEntryDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Before old words after." }] }] });
    expect(entryContentToMarkdown(mergeSelection({ from: 7, to: 18, content: plain }, "new words"))).toBe("Before new words after.\n");
  });
});
