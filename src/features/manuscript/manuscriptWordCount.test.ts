import { describe, expect, it } from "vitest";
import { countManuscriptWords } from "./manuscriptWordCount";

describe("manuscript word count", () => {
  it("counts document text without counting format metadata", () => {
    const content = JSON.stringify({
      format: "tiptap",
      version: 1,
      document: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello 世界" }] }] },
      html: "<p>Hello 世界</p>",
    });
    expect(countManuscriptWords(content)).toBe(3);
  });

  it("accepts older HTML content", () => {
    expect(countManuscriptWords("<p>Two words and 山川</p>")).toBe(5);
  });
});
