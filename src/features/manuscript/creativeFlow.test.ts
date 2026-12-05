import { afterEach, describe, expect, it, vi } from "vitest";

import type { Entry } from "../entries/types";
import type { TimelineItem } from "../timeline/types";
import type { WorldProfile } from "../world/types";
import { buildCreativeContext, canRestoreCreativeRun, creativeCandidateToDocument, isCreativeCandidateReviewed, isCreativeRun, isCreativeRunStale, requestCreativeCompletion, resolveCreativeEndpoint, type CreativeRun } from "./creativeFlow";
import { createEntryDocument, entryContentToMarkdown, parseEntryDocument } from "../entries/utils/entryDocument";
import type { Manuscript, ManuscriptNode } from "./types";

const world: WorldProfile = { name: "Harbor", description: "The harbor is sealed at night.", memo: "No magic.", createdAt: "", updatedAt: "" };
const manuscript: Manuscript = { id: "m", worldId: "w", title: "Tide", synopsis: "A missing ship.", status: "drafting", targetWordCount: null, createdAt: "", updatedAt: "" };
const node: ManuscriptNode = {
  id: "chapter-2", manuscriptId: "m", parentId: null, kind: "chapter", title: "The gate", synopsis: "Find the witness.",
  content: "A lantern went out.", order: 1, status: "draft", povEntryId: "character-1", characterEntryIds: ["character-1"],
  locationEntryIds: ["location-1"], timelineItemIds: ["event-1"], createdAt: "", updatedAt: "",
};
const entries: Entry[] = [
  { id: "character-1", title: "Mira", type: "Character", summary: "Witness", content: "Mira cannot swim.", tags: [], createdAt: "", updatedAt: "" },
  { id: "location-1", title: "North gate", type: "Location", summary: "Locked at sunset", content: "Iron gate.", tags: [], createdAt: "", updatedAt: "" },
  { id: "unlinked", title: "Secret temple", type: "Location", summary: "Outside this scene", content: "A hidden place.", tags: [], createdAt: "", updatedAt: "" },
];
const timelineItems: TimelineItem[] = [{ id: "event-1", entryId: null, title: "Gate closure", startYear: 12, endYear: null, description: "Closed before dusk.", color: null }];

describe("creative flow context", () => {
  it("uses linked facts and the previous section without leaking unrelated entries", () => {
    const previous = { ...node, id: "chapter-1", title: "Arrival", content: "The ship docked.", order: 0 };
    const context = buildCreativeContext({ worldId: "w", world, manuscript, node, nodes: [previous, node], entries, timelineItems });
    expect(context.text).toContain("Mira cannot swim");
    expect(context.text).toContain("Closed before dusk");
    expect(context.text).toContain("The ship docked");
    expect(context.text).not.toContain("Secret temple");
    expect(context.sources.map((source) => source.id)).toContain("character-1");
  });

  it("marks saved proposals stale when prose or cited facts change", () => {
    const input = { worldId: "w", world, manuscript, node, nodes: [node], entries, timelineItems };
    const context = buildCreativeContext(input);
    const run: CreativeRun = { id: "r", worldId: "w", manuscriptId: "m", nodeId: node.id, createdAt: "", baselineContent: node.content, baselineStatus: node.status, context };
    expect(isCreativeRunStale(run, context, node, "w", "m")).toBe(false);
    expect(isCreativeRunStale(run, context, { ...node, content: "Changed" }, "w", "m")).toBe(true);
    const changedContext = buildCreativeContext({ ...input, entries: entries.map((entry) => entry.id === "character-1" ? { ...entry, summary: "A different witness" } : entry) });
    expect(isCreativeRunStale(run, changedContext, node, "w", "m")).toBe(true);
  });

  it("invalidates changes beyond a source excerpt and keeps context within its budget", () => {
    const longEntries = entries.map((entry) => ({ ...entry, content: "a".repeat(20_000) }));
    const input = { worldId: "w", world, manuscript, node, nodes: [node], entries: longEntries, timelineItems };
    const context = buildCreativeContext(input);
    const changed = buildCreativeContext({ ...input, entries: longEntries.map((entry) => ({ ...entry, content: `${entry.content}changed` })) });
    expect(changed.text).toBe(context.text);
    expect(changed.fingerprint).not.toBe(context.fingerprint);
    const many = Array.from({ length: 80 }, (_, index) => ({ ...entries[0], id: `e-${index}`, title: "z".repeat(500), content: "a".repeat(5000) }));
    expect(buildCreativeContext({ ...input, entries: many, node: { ...node, characterEntryIds: many.map((entry) => entry.id) } }).text.length).toBeLessThanOrEqual(32_000);
  });

  it("protects the full existing prose when the section synopsis is very long", () => {
    const prose = `${"Original prose. ".repeat(600)}The final original sentence.`;
    const context = buildCreativeContext({ worldId: "w", world, manuscript, node: { ...node, content: prose, synopsis: "Long outline. ".repeat(3000) }, nodes: [node], entries, timelineItems });
    expect(context.text).toContain(prose);
    expect(context.text).toContain("The final original sentence.");
    expect(context.text.length).toBeLessThanOrEqual(32_000);
    const empty = buildCreativeContext({ worldId: "w", world, manuscript, node: { ...node, content: "", synopsis: "" }, nodes: [node], entries, timelineItems });
    expect(empty.sources.some((source) => source.kind === "section" && source.id === node.id)).toBe(true);
    expect(empty.text).toContain(node.title);
  });

  it("requires review of the exact candidate and validates portable records", () => {
    const context = buildCreativeContext({ worldId: "w", world, manuscript, node, nodes: [node], entries, timelineItems });
    const run: CreativeRun = { id: "r", worldId: "w", manuscriptId: "m", nodeId: node.id, createdAt: "", baselineContent: node.content, baselineStatus: node.status, context, candidate: "Reviewed prose", auditedCandidate: "Reviewed prose", audit: "No issues" };
    expect(isCreativeRun(run)).toBe(true);
    expect(isCreativeRun({ ...run, passages: [{ index: 0, markdown: "Selected replacement" }] })).toBe(true);
    expect(isCreativeRun({ ...run, passages: [{ index: 0, markdown: "First" }, { index: 0, markdown: "Duplicate" }] })).toBe(false);
    expect(isCreativeRun({ ...run, passages: [] })).toBe(false);
    expect(isCreativeCandidateReviewed(run)).toBe(true);
    expect(isCreativeCandidateReviewed({ ...run, audit: "Keep the ending unresolved." })).toBe(true);
    expect(isCreativeCandidateReviewed({ ...run, audit: "" })).toBe(true);
    expect(isCreativeCandidateReviewed({ ...run, audit: undefined })).toBe(false);
    expect(isCreativeCandidateReviewed({ ...run, candidate: "Edited prose" })).toBe(false);
    expect(isCreativeCandidateReviewed({ ...run, auditedCandidate: undefined })).toBe(false);
    expect(isCreativeRun({ ...run, apiKey: "should-never-be-stored" })).toBe(false);
    expect(isCreativeRun({ ...run, context: { ...context, sources: [null] } })).toBe(false);
    expect(isCreativeRun({ ...run, context: { ...context, text: "a".repeat(33_000) } })).toBe(true);
    expect(isCreativeRun({ ...run, context: { ...context, text: "a".repeat(100_001) } })).toBe(false);
    expect(isCreativeRun({ ...run, baselineStatus: ["draft"] })).toBe(false);
    const accepted: CreativeRun = { ...run, acceptedContent: "Accepted", acceptedStatus: "revised", acceptedAt: "2026-01-01" };
    expect(canRestoreCreativeRun(accepted, { ...node, content: "Accepted", status: "revised" })).toBe(true);
    expect(canRestoreCreativeRun(accepted, { ...node, content: "Author edit", status: "revised" })).toBe(false);
    expect(canRestoreCreativeRun(accepted, { ...node, content: "Accepted", status: "final" })).toBe(false);
  });

  it("preserves unchanged formatted blocks and image references when accepting prose", () => {
    const baseline = createEntryDocument({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Mira waited.", marks: [{ type: "bold" }, { type: "underline" }] }] },
      { type: "assetImage", attrs: { assetId: "harbor", alt: "Harbor" } },
      { type: "paragraph", content: [{ type: "text", text: "Change this sentence." }] },
      { type: "paragraph", content: [{ type: "text", text: "Read the chart.", marks: [{ type: "link", attrs: { href: "https://example.com/chart" } }] }] },
    ] });
    const candidate = `${entryContentToMarkdown(baseline).trim().replace("Change this sentence.", "The gate opened.")}\n\nA new paragraph.`;
    const result = parseEntryDocument(creativeCandidateToDocument(baseline, candidate))!;
    const original = parseEntryDocument(baseline)!;
    expect(result.document.content?.[0]).toEqual(original.document.content?.[0]);
    expect(result.document.content?.[1]).toEqual(original.document.content?.[1]);
    expect(result.document.content?.[3]).toEqual(original.document.content?.[3]);
    expect(entryContentToMarkdown(JSON.stringify(result))).toContain("The gate opened.");
    expect(entryContentToMarkdown(JSON.stringify(result))).toContain("A new paragraph.");
    expect(() => creativeCandidateToDocument(baseline, "a".repeat(40_001))).toThrow("too long");
  });
  it("accepts generated Markdown marks, lists and code blocks as rich text", () => {
    const candidate = "A **bold** claim with a [source](https://example.com).\n\n- [x] Check the gate\n\n```text\nA coded message\n```";
    const content = parseEntryDocument(creativeCandidateToDocument("", candidate))!.document.content!;
    expect(content[0].content?.find((item) => item.text === "bold")?.marks).toEqual([{ type: "bold" }]);
    expect(content[0].content?.find((item) => item.text === "source")?.marks).toMatchObject([{ type: "link", attrs: { href: "https://example.com" } }]);
    expect(content[1].type).toBe("taskList");
    expect(content[1].content?.[0].attrs?.checked).toBe(true);
    expect(content[2].type).toBe("codeBlock");
  });
  it("retains existing assets when generated prose moves them or revises their captions", () => {
    const baseline = createEntryDocument({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "The harbor." }] },
      { type: "assetImage", attrs: { assetId: "harbor", alt: "Harbor" } },
    ] });
    const candidate = "![Harbor after sunset](world-studio-asset://harbor)\n\nThe harbor.";
    const content = parseEntryDocument(creativeCandidateToDocument(baseline, candidate))!.document.content!;
    expect(content[0]).toMatchObject({ type: "assetImage", attrs: { assetId: "harbor", alt: "Harbor after sunset" } });
    expect(() => creativeCandidateToDocument(baseline, "![Invented](world-studio-asset://unknown)")).toThrow();
  });
  it("matches complete Markdown blocks without extracting original prose from inside code", () => {
    const baseline = createEntryDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Mira waited.", marks: [{ type: "underline" }] }] }] });
    const result = parseEntryDocument(creativeCandidateToDocument(baseline, "```text\n\nMira waited.\n\n```"))!.document.content!;
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("codeBlock");
    expect(result[0].content?.[0].text).toContain("Mira waited.");
  });
  it("preserves unchanged special blocks and formatting after the author reorders them", () => {
    const baseline = createEntryDocument({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "A final thought.", marks: [{ type: "underline" }] }] },
      { type: "worldBlock", attrs: { kind: "canon", label: "Harbor rule" }, content: [{ type: "paragraph", content: [{ type: "text", text: "No magic." }] }] },
    ] });
    const blocks = parseEntryDocument(baseline)!.document.content!;
    const candidate = [...blocks].reverse().map((block) => entryContentToMarkdown(createEntryDocument({ type: "doc", content: [block] })).trim()).join("\n\n");
    expect(parseEntryDocument(creativeCandidateToDocument(baseline, candidate))!.document.content).toEqual([...blocks].reverse());
  });
});

describe("creative model request", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [" https://api.deepseek.com ", "https://api.deepseek.com/chat/completions"],
    ["https://api.deepseek.com/", "https://api.deepseek.com/chat/completions"],
    ["https://api.deepseek.com/v1/", "https://api.deepseek.com/v1/chat/completions"],
    ["https://gateway.example/openai/v1?api-version=2026", "https://gateway.example/openai/v1/chat/completions?api-version=2026"],
    ["https://api.deepseek.com/chat/completions/", "https://api.deepseek.com/chat/completions"],
    ["http://localhost:11434/v1", "http://localhost:11434/v1/chat/completions"],
    ["http://[::1]:11434/v1", "http://[::1]:11434/v1/chat/completions"],
    ["http://127.0.0.1:4173/mock/edit-review", "http://127.0.0.1:4173/mock/edit-review"],
    ["https://gateway.example/custom/?mode=chat", "https://gateway.example/custom/?mode=chat"],
  ])("resolves %s without changing explicit custom routes", (input, expected) => {
    expect(resolveCreativeEndpoint(input).href).toBe(expected);
  });

  it.each(["", "/v1", "not a url", "https://user:password@example.com/v1"])("rejects invalid or embedded credential URLs before sending requests: %s", async (endpoint) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestCreativeCompletion({ endpoint, model: "test", apiKey: "" }, [])).rejects.toMatchObject({ code: "invalidEndpoint" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the DeepSeek base URL and keeps the configured model and key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "Plan" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    await requestCreativeCompletion({ endpoint: "https://api.deepseek.com", model: " deepseek-flash ", apiKey: " test-key " }, [{ role: "user", content: "Write" }]);
    const [url, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.href).toBe("https://api.deepseek.com/chat/completions");
    expect(options.headers).toMatchObject({ Authorization: "Bearer test-key" });
    expect(JSON.parse(String(options.body)).model).toBe("deepseek-flash");
    expect(options).toMatchObject({ mode: "cors", credentials: "omit" });
  });

  it.each([[404, "notFound"], [401, "unauthorized"], [403, "forbidden"], [429, "rateLimited"], [503, "server"], [400, "http"]])("reports HTTP %i with safe provider details", async (status, code) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "Invalid sk-test-key; Bearer another-key" } }), { status: Number(status) })));
    await expect(requestCreativeCompletion({ endpoint: "https://api.deepseek.com", model: "test", apiKey: "sk-test-key" }, [])).rejects.toMatchObject({ code, status, detail: "Invalid [redacted]; Bearer [redacted]" });
  });

  it("keeps an HTTP status when the provider returns HTML instead of JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>Not Found</html>", { status: 404 })));
    await expect(requestCreativeCompletion({ endpoint: "https://example.com", model: "test", apiKey: "" }, [])).rejects.toMatchObject({ code: "notFound", status: 404, detail: "" });
  });

  it("separates browser network failures from deliberate cancellation", async () => {
    const provider = { endpoint: "https://example.com", model: "test", apiKey: "" };
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(requestCreativeCompletion(provider, [])).rejects.toMatchObject({ code: "network" });
    const abort = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));
    await expect(requestCreativeCompletion(provider, [])).rejects.toBe(abort);
  });

  it.each(["<html>Login page</html>", "null", '{"message":"Use another endpoint"}'])("explains a successful response with the wrong format", async (body) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
    await expect(requestCreativeCompletion({ endpoint: "https://example.com", model: "test", apiKey: "" }, [])).rejects.toMatchObject({ code: "invalidResponse" });
  });

  it("sends a chat completion without an authorization header when no key is supplied", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "Draft text" } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestCreativeCompletion({ endpoint: "http://localhost:11434/v1/chat/completions", model: "local", apiKey: "" }, [{ role: "user", content: "Write" }]);
    expect(result).toBe("Draft text");
    const [, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(options.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(options.body))).toMatchObject({ model: "local", stream: false });
  });

  it("rejects truncated output and insecure remote endpoints", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "Partial" } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestCreativeCompletion({ endpoint: "https://example.com/v1/chat/completions", model: "test", apiKey: "key" }, [{ role: "user", content: "Write" }])).rejects.toThrow("truncated");
    await expect(requestCreativeCompletion({ endpoint: "http://example.com/v1/chat/completions", model: "test", apiKey: "key" }, [{ role: "user", content: "Write" }])).rejects.toThrow("HTTPS");
  });
});
