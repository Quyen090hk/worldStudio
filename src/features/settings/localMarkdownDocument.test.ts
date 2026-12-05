import { describe, expect, it } from "vitest";
import { createEntryDocument, entryContentToHtml, entryContentToMarkdown, parseEntryDocument } from "../entries/utils/entryDocument";
import { localMarkdownToDocument } from "./localMarkdownDocument";
import { entryToReadableMarkdown, mergeLocalMarkdownContent, parseLocalEntry, safeMirrorFileName } from "./workspaceReadableMirror";
import type { Entry } from "../entries/types";

describe("editable local Markdown", () => {
  it("imports nested formatting, lists, code and tables as structured editor nodes", () => {
    const value = localMarkdownToDocument("# Header\n\n**Bold** and *italic* with [a link](https://example.com).\n\n- First\n- Second\n\n```ts\nconst answer = 42;\n```\n\n| Name | Role |\n| --- | --- |\n| River | Mage |");
    const html = entryContentToHtml(value);
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<pre><code>");
    expect(html).toContain("<table>");
    expect(html).toContain("<td><p>River</p></td>");
  });
  it("refuses unsupported HTML, unsafe links and unknown image assets", () => {
    expect(() => localMarkdownToDocument("<script>alert(1)</script>")).toThrow();
    expect(() => localMarkdownToDocument("[Danger](javascript:alert)" )).toThrow();
    expect(() => localMarkdownToDocument("![Image](world-studio-asset://missing)")).toThrow();
  });
  it.each(["\n", "\n\n"])("imports task lists with a %j separator and retains checked states", (separator) => {
    const document = parseEntryDocument(localMarkdownToDocument(`- [x] Finished${separator}- [ ] Pending`))!.document;
    expect(document.content?.[0].type).toBe("taskList");
    expect(document.content?.[0].content?.map((item) => item.attrs?.checked)).toEqual([true, false]);
    expect(entryContentToMarkdown(createEntryDocument(document))).toContain("- [x] Finished\n- [ ] Pending");
  });
  it("preserves unchanged special blocks and local image references", () => {
    const original = createEntryDocument({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Before", marks: [{ type: "underline" }] }] },
      { type: "assetImage", attrs: { assetId: "art", alt: "Portrait", title: "Keeps title" } },
      { type: "worldBlock", attrs: { kind: "canon", label: "Rule" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Magic is rare" }] }] },
      { type: "paragraph", content: [{ type: "text", text: "After" }] },
    ] });
    const edited = entryContentToMarkdown(original).replace("After", "**Changed**");
    const next = mergeLocalMarkdownContent(original, edited);
    expect(parseEntryDocument(next)?.document.content?.slice(0, 3)).toEqual(parseEntryDocument(original)?.document.content?.slice(0, 3));
    expect(entryContentToHtml(next)).toContain("<strong>Changed</strong>");
  });
  it("does not strip metadata, media, or properties on a prose-only round trip", () => {
    const entry: Entry = { id: "entry", type: "Character", title: "Writer", summary: "A reader", tags: ["ink"], createdAt: "2026-01-01", updatedAt: "2026-01-01", media: { primaryAssetId: "art" }, properties: [{ id: "prop", label: "Age", type: "text", value: "23" }], content: "Original" };
    const edited = entryToReadableMarkdown(entry).replace("Original", "New **text**");
    const imported = parseLocalEntry(edited, entry);
    expect(imported.media).toEqual(entry.media);
    expect(imported.properties).toEqual(entry.properties);
    expect(imported.summary).toBe(entry.summary);
    expect(entryContentToHtml(imported.content)).toContain("<strong>text</strong>");
    expect(() => parseLocalEntry(edited.replace('id: "entry"', 'id: "other"'), entry)).toThrow();
  });
  it("keeps IDs from escaping a filename", () => {
    expect(safeMirrorFileName("..", "../../outside")).not.toContain("/");
  });
});
