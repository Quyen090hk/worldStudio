import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";

async function createWork(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    localStorage.setItem("world-studio-theme", "light");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  const setup = page.getByLabel("World name");
  await expect(setup.or(page.getByRole("button", { name: /Switch world:/ }))).toBeVisible();
  if (await setup.isVisible()) {
    await setup.fill("Creative Flow World");
    await page.getByRole("button", { name: "Enter the workspace" }).click();
  }
  await page.getByRole("textbox", { name: "Work title" }).fill("The Harbor");
  await page.getByRole("button", { name: "Create and begin writing" }).click();
}

async function configure(page: Page, endpoint: string) {
  await page.getByRole("button", { name: "Open writing assistant (full section)" }).click();
  await page.getByRole("textbox", { name: "Chat completions endpoint" }).fill(endpoint);
  await page.getByRole("textbox", { name: "Model name" }).fill("test-model");
}

test("completes the workflow from a DeepSeek base URL and displays its resolved request path", async ({ page }) => {
  await createWork(page);
  const calls: string[] = [];
  await page.route("https://api.deepseek.com/chat/completions", async (route) => {
    const request = route.request().postDataJSON() as { model: string; messages: Array<{ content: string }> };
    expect(request.model).toBe("deepseek-flash");
    const system = request.messages[0].content;
    calls.push(system);
    const content = system.includes("story planner") ? "Harbor plan" : system.includes("fiction writer") ? "Mira opened the gate." : "No continuity issues.";
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ choices: [{ finish_reason: "stop", message: { content } }] }) });
  });
  await configure(page, "https://api.deepseek.com");
  await page.getByRole("textbox", { name: "Model name" }).fill("deepseek-flash");
  await expect(page.getByText("Request path: https://api.deepseek.com/chat/completions", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Plan → draft → review" }).click();
  await expect(page.getByRole("textbox", { name: "Editorial findings", exact: true })).toHaveValue("No continuity issues.");
  expect(calls).toHaveLength(3);
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("shows a localized 404 with provider details and reopens connection settings", async ({ page }, testInfo) => {
  await createWork(page);
  await page.route("https://api.deepseek.com/chat/completions", (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { message: "Model not found" } }) }));
  await configure(page, "https://api.deepseek.com");
  if (testInfo.project.name === "mobile-chromium") await page.getByRole("button", { name: "Manuscript", exact: true }).click();
  await page.getByRole("button", { name: "Language: English", exact: true }).click();
  if (testInfo.project.name === "mobile-chromium") await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "规划 → 起草 → 审稿" }).click();
  await expect(page.getByRole("alert")).toContainText("请求失败（404）：接口路径或模型未找到");
  await expect(page.getByRole("alert")).toContainText("服务商信息：Model not found");
  await expect(page.getByRole("textbox", { name: "Chat Completions 接口地址" })).toBeVisible();
});

async function selectWords(page: Page, paragraphIndex: number, words: string, keyboard: boolean, openAssistant = true) {
  const paragraph = page.locator('[contenteditable="true"] p').nth(paragraphIndex);
  await paragraph.scrollIntoViewIfNeeded();
  await paragraph.click();
  await page.evaluate(() => document.fonts.ready);
  const points = await paragraph.evaluate((element, value) => {
    const start = element.textContent!.indexOf(value);
    if (start < 0) throw new Error("Missing selected words");
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const point = (position: number) => {
      let offset = position;
      for (const node of nodes) {
        if (offset <= node.length) {
          const range = document.createRange(); range.setStart(node, offset); range.collapse(true);
          const rect = range.getBoundingClientRect(); return { x: rect.x, y: rect.y + rect.height / 2 };
        }
        offset -= node.length;
      }
      throw new Error("Invalid selection point");
    };
    return { start: point(start), end: point(start + value.length) };
  }, words);
  await page.mouse.move(points.start.x, points.start.y);
  if (keyboard) {
    await page.mouse.click(points.start.x, points.start.y);
    await page.keyboard.down("Shift");
    for (let index = 0; index < words.length; index++) await page.keyboard.press("ArrowRight");
    await page.keyboard.up("Shift");
  } else {
    await page.mouse.down();
    await page.mouse.move(points.end.x, points.end.y, { steps: 15 });
    await page.mouse.up();
  }
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(words);
  await expect(page.getByRole("button", { name: "AI assistance", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Revise selected text" })).toHaveCount(0);
  if (!openAssistant) return;
  await page.getByRole("button", { name: "AI assistance", exact: true }).click();
  const popup = page.getByRole("dialog", { name: "Revise selected text" });
  await expect(popup).toBeVisible();
  await popup.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
}

test("revises mouse-selected text in place, preserves untouched rich text and restores the original", async ({ page }, testInfo) => {
  await createWork(page);
  const editor = page.locator('[contenteditable="true"]');
  await editor.click();
  await editor.evaluate((element) => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/html", "<p><strong>Before </strong>old words<u> after.</u></p><p>Keep this paragraph.</p>");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clipboard, bubbles: true, cancelable: true }));
  });
  await expect(editor.locator("p")).toHaveCount(2);
  const paragraphContent = () => editor.locator("p").evaluateAll((paragraphs) => paragraphs.map((paragraph) => paragraph.innerHTML));
  const baseline = await paragraphContent();
  const revisions: string[] = [];
  let audits = 0;
  const endpoint = "http://127.0.0.1:4173/mock/selected-text";
  await page.route(endpoint, async (route) => {
    const request = route.request().postDataJSON() as { messages: Array<{ content: string }> };
    const revising = request.messages[0].content.includes("fiction reviser");
    if (revising) revisions.push(request.messages[1].content);
    else audits++;
    const content = revising ? (revisions.length === 1 ? "new words" : "quiet words") : "Review complete.";
    await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { content } }] } });
  });
  await expect(page.getByRole("button", { name: "Select passages", exact: true })).toHaveCount(0);
  await selectWords(page, 0, "old words", testInfo.project.name === "mobile-chromium");
  await page.getByRole("textbox", { name: "Chat completions endpoint" }).fill(endpoint);
  await page.getByRole("textbox", { name: "Model name" }).fill("test-model");
  const direction = "Use quieter wording while preserving the sentence.";
  await expect(page.getByRole("button", { name: "Plan → draft → review" })).toHaveCount(0);
  await expect(page.locator('.ws-manuscript-tools textarea')).toHaveCount(0);
  await page.getByRole("textbox", { name: "Revision requirements" }).fill(direction);
  await page.screenshot({ path: testInfo.outputPath("text-selection-light.png"), animations: "disabled" });
  const popup = page.getByRole("dialog", { name: "Revise selected text" });
  const box = await popup.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(page.viewportSize()!.width - box!.x - box!.width).toBeCloseTo(12, 0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.getByRole("button", { name: "Revise as requested", exact: true }).click();
  await expect(page.getByRole("button", { name: "Replace selected text" })).toBeEnabled();
  const previewBox = await popup.boundingBox();
  expect(previewBox!.x).toBeCloseTo(box!.x, 0);
  expect(previewBox!.y).toBeCloseTo(box!.y, 0);
  await popup.evaluate((element) => element.scrollBy(0, 120));
  const scrolledBox = await popup.boundingBox();
  expect(scrolledBox!.x).toBeCloseTo(box!.x, 0);
  expect(scrolledBox!.y).toBeCloseTo(box!.y, 0);
  await expect(page.getByRole("textbox", { name: "Editable candidate" })).toHaveCount(0);
  await expect(page.getByText("Full candidate preview", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toHaveCount(0);
  expect(revisions[0]).toContain("Selected text to replace:\nold words");
  expect(revisions[0]).toContain(direction);
  expect(await paragraphContent()).toEqual(baseline);
  await page.reload();
  await page.getByRole("button", { name: "Resume selected text revision", exact: true }).click();
  await expect(page.getByText("new words", { exact: true })).toBeVisible();
  await page.locator('.creative-audit summary').click();
  await page.getByRole("textbox", { name: "Editorial findings", exact: true }).fill("Make the wording restrained.");
  await page.getByRole("button", { name: "Revise selection from findings" }).click();
  await expect(page.getByText("quiet words", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace selected text" })).toBeEnabled();
  expect(revisions[1]).toContain("Make the wording restrained.");
  expect(revisions[1]).toContain("Selected text to replace:\nnew words");
  expect(audits).toBe(2);
  await page.getByRole("button", { name: "Close writing assistant" }).click();
  if (testInfo.project.name === "mobile-chromium") await page.getByRole("button", { name: "Manuscript", exact: true }).click();
  await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
  if (testInfo.project.name === "mobile-chromium") await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Resume selected text revision", exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath("text-preview-dark.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Replace selected text" }).click();
  await expect(editor.locator("p").nth(0)).toHaveText("Before quiet words after.");
  await expect(editor.locator("p").nth(1)).toHaveText("Keep this paragraph.");
  await expect(editor.locator("strong")).toHaveText("Before ");
  await expect(editor.locator("u")).toHaveText(" after.");
  await page.getByRole("button", { name: "Undo selected text revision" }).click();
  expect(await paragraphContent()).toEqual(baseline);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("preserves the original selection tools and opens AI only on request", async ({ page }, testInfo) => {
  await createWork(page);
  const editor = page.locator('[contenteditable="true"]');
  await editor.fill("Before old words after.");
  await selectWords(page, 0, "old words", false, false);
  for (const name of ["Bold", "Italic", "Underline", "Highlight", "Strikethrough", "Inline code", "Add or edit link"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await page.screenshot({ path: testInfo.outputPath("selection-toolbar.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(editor.locator("strong")).toHaveText("old words");
  await expect(page.getByRole("dialog", { name: "Revise selected text" })).toHaveCount(0);
  await page.getByRole("button", { name: "AI assistance", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Revise selected text" })).toBeVisible();
  await expect(page.getByText("Selected original text", { exact: true })).toBeVisible();
  await expect(page.getByText("Text formatting", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Revise selected text" })).toHaveCount(0);
  await selectWords(page, 0, "old words", false);
  await page.getByRole("textbox", { name: "Revision requirements" }).fill("Use another phrase.");
  await editor.fill("The author changed this text.");
  await expect(page.getByRole("alert")).toContainText("The text changed.");
  await expect(page.getByRole("button", { name: "Revise as requested", exact: true })).toBeDisabled();
  await page.getByRole("textbox", { name: "Revision requirements" }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Revise selected text" })).toHaveCount(0);
  await expect(editor).toHaveText("The author changed this text.");
});

test("accepts a selection in its popup and allows another selection immediately", async ({ page }, testInfo) => {
  await createWork(page);
  const editor = page.locator('[contenteditable="true"]');
  await editor.fill("Before old words after.");
  const endpoint = "http://127.0.0.1:4173/mock/repeated-selection";
  let revisions = 0;
  await page.route(endpoint, async (route) => {
    const request = route.request().postDataJSON() as { messages: Array<{ content: string }> };
    const content = request.messages[0].content.includes("fiction reviser") ? (++revisions === 1 ? "new words" : "quiet words") : "Reviewed.";
    await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { content } }] } });
  });
  await selectWords(page, 0, "old words", testInfo.project.name === "mobile-chromium");
  const firstPosition = await page.getByRole("dialog", { name: "Revise selected text" }).boundingBox();
  await page.getByRole("textbox", { name: "Chat completions endpoint" }).fill(endpoint);
  await page.getByRole("textbox", { name: "Model name" }).fill("test-model");
  await page.getByRole("textbox", { name: "Revision requirements" }).fill("Change the wording.");
  await page.getByRole("button", { name: "Revise as requested", exact: true }).click();
  await expect(page.getByRole("button", { name: "Replace selected text" })).toBeEnabled();
  await page.getByRole("button", { name: "Replace selected text" }).click();
  await expect(editor).toHaveText("Before new words after.");
  await expect(page.getByRole("button", { name: "Undo selected text revision" })).toBeEnabled();
  await page.getByRole("button", { name: "Close writing assistant" }).click();
  await selectWords(page, 0, "new words", testInfo.project.name === "mobile-chromium");
  const secondPosition = await page.getByRole("dialog", { name: "Revise selected text" }).boundingBox();
  expect(secondPosition!.x).toBeCloseTo(firstPosition!.x, 0);
  expect(secondPosition!.y).toBeCloseTo(firstPosition!.y, 0);
  await page.getByRole("textbox", { name: "Revision requirements" }).fill("Make it quiet.");
  await page.getByRole("button", { name: "Revise as requested", exact: true }).click();
  await expect(page.getByRole("button", { name: "Replace selected text" })).toBeEnabled();
  await page.getByRole("button", { name: "Replace selected text" }).click();
  await expect(editor).toHaveText("Before quiet words after.");
  await page.getByRole("button", { name: "Undo selected text revision" }).click();
  await expect(editor).toHaveText("Before new words after.");
});

test("keeps selected text proposals separate from full-section revision and acceptance", async ({ page }, testInfo) => {
  await createWork(page);
  const editor = page.locator('[contenteditable="true"]');
  await editor.fill("Before old words after.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Keep this paragraph.");
  const baseline = await editor.locator("p").evaluateAll((paragraphs) => paragraphs.map((paragraph) => paragraph.innerHTML));
  const endpoint = "http://127.0.0.1:4173/mock/separate-scopes";
  const localPrompts: string[] = [];
  const fullPrompts: string[] = [];
  await page.route(endpoint, async (route) => {
    const request = route.request().postDataJSON() as { messages: Array<{ content: string }> };
    let content = "Review complete.";
    if (request.messages[0].content.includes("fiction reviser")) {
      if (request.messages[1].content.includes("Selected text to replace:")) {
        localPrompts.push(request.messages[1].content);
        content = localPrompts.length === 1 ? "new words" : "quiet words";
      } else {
        fullPrompts.push(request.messages[1].content);
        content = "Entire chapter rewritten.\n\nNew ending.";
      }
    }
    await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { content } }] } });
  });
  await configure(page, endpoint);
  await expect(page.getByRole("dialog", { name: "Writing assistant (full section)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review current text", exact: true }).click();
  await expect(page.getByRole("button", { name: "Revise from findings", exact: true })).toBeEnabled();
  await page.getByRole("textbox", { name: "Editorial findings", exact: true }).fill("Rewrite the full chapter.");
  await page.getByRole("button", { name: "Close writing assistant", exact: true }).click();
  await selectWords(page, 0, "old words", testInfo.project.name === "mobile-chromium");
  await expect(page.getByRole("textbox", { name: "Revision requirements" })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Accept into manuscript", exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Revision requirements" }).fill("Change just these words.");
  await page.getByRole("button", { name: "Revise as requested", exact: true }).click();
  await expect(page.getByRole("button", { name: "Replace selected text", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Close writing assistant", exact: true }).click();
  await page.getByRole("button", { name: "Open writing assistant (full section)", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Editorial findings", exact: true })).toHaveValue("Rewrite the full chapter.");
  await expect(page.getByRole("textbox", { name: "Editable candidate", exact: true })).toHaveValue("Before old words after.\n\nKeep this paragraph.");
  await page.getByRole("button", { name: "Revise from findings", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Editable candidate", exact: true })).toHaveValue("Entire chapter rewritten.\n\nNew ending.");
  await expect(page.getByRole("button", { name: "Accept into manuscript", exact: true })).toBeEnabled();
  expect(fullPrompts[0]).toContain("Rewrite the full chapter.");
  await page.reload();
  await page.getByRole("button", { name: "Resume selected text revision", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Revise selected text", exact: true })).toBeVisible();
  await expect(page.getByText("new words", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Editable candidate", exact: true })).toHaveCount(0);
  await expect(page.getByText("Full candidate preview", { exact: true })).toHaveCount(0);
  await page.locator('.creative-audit summary').click();
  await page.getByRole("textbox", { name: "Editorial findings", exact: true }).fill("Make the wording quiet.");
  await page.getByRole("button", { name: "Revise selection from findings", exact: true }).click();
  await expect(page.getByText("quiet words", { exact: true })).toBeVisible();
  expect(localPrompts[1]).toContain("Selected text to replace:\nnew words");
  await page.getByRole("button", { name: "Replace selected text", exact: true }).click();
  await expect(editor.locator("p").nth(0)).toHaveText("Before quiet words after.");
  await expect(editor.locator("p").nth(1)).toHaveText("Keep this paragraph.");
  await page.getByRole("button", { name: "Close writing assistant", exact: true }).click();
  await page.getByRole("button", { name: "Open writing assistant (full section)", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Editable candidate", exact: true })).toHaveValue("Entire chapter rewritten.\n\nNew ending.");
  await expect(page.getByRole("button", { name: "Accept into manuscript", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Close writing assistant", exact: true }).click();
  await page.getByRole("button", { name: "Resume selected text revision", exact: true }).click();
  await page.getByRole("button", { name: "Undo selected text revision", exact: true }).click();
  expect(await editor.locator("p").evaluateAll((paragraphs) => paragraphs.map((paragraph) => paragraph.innerHTML))).toEqual(baseline);
  await page.getByRole("button", { name: "Open writing assistant (full section)", exact: true }).click();
  await expect(page.getByRole("button", { name: "Accept into manuscript", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Accept into manuscript", exact: true }).click();
  await expect(editor.locator("p").nth(0)).toHaveText("Entire chapter rewritten.");
  await expect(editor.locator("p").nth(1)).toHaveText("New ending.");
});

test("saves author-edited findings and submits their current revision direction", async ({ page }) => {
  await createWork(page);
  const editor = page.locator('[contenteditable="true"]');
  await editor.fill("Original chapter.");
  const endpoint = "http://127.0.0.1:4173/mock/author-findings";
  const initialFindings = "Explain why Mira opens the gate.";
  let audits = 0;
  let revisionPrompt = "";
  let releaseRevision!: () => void;
  const pendingRevision = new Promise<void>((resolve) => { releaseRevision = resolve; });
  await page.route(endpoint, async (route) => {
    const request = route.request().postDataJSON() as { messages: Array<{ content: string }> };
    const revising = request.messages[0].content.includes("fiction reviser");
    if (revising) { revisionPrompt = request.messages[1].content; await pendingRevision; }
    const content = revising ? "Mira waited in silence. The gate remained closed." : ++audits === 1 ? initialFindings : "Revised section reviewed.";
    await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { content } }] } });
  });
  await configure(page, endpoint);
  await page.getByRole("button", { name: "Review current text" }).click();
  const findings = page.getByRole("textbox", { name: "Editorial findings", exact: true });
  const revise = page.getByRole("button", { name: "Revise from findings" });
  await expect(findings).toHaveValue(initialFindings);
  await expect(findings).toBeEditable();
  await findings.fill("");
  await expect(findings).toBeVisible();
  await expect(revise).toBeDisabled();
  await findings.fill("   ");
  await expect(revise).toBeDisabled();
  const authorFindings = "保留悬念，不要打开门。\n减少解释，改用沉默表现人物动机。";
  await findings.fill(authorFindings);
  await expect(revise).toBeEnabled();
  await expect(editor).toHaveText("Original chapter.");
  await page.reload();
  await page.getByRole("button", { name: "Writing assistant (full section)", exact: true }).click();
  await expect(findings).toHaveValue(authorFindings);
  const currentFindings = `${authorFindings}\n结尾保持克制。`;
  await findings.fill(currentFindings);
  try {
    await revise.click();
    await expect.poll(() => revisionPrompt).toContain(currentFindings);
    expect(revisionPrompt).not.toContain(initialFindings);
    await expect(findings).toHaveAttribute("readonly", "");
  } finally { releaseRevision(); }
  await expect(findings).toHaveValue("Revised section reviewed.");
  await expect(findings).toBeEditable();
  await expect(page.getByRole("textbox", { name: "Editable candidate" })).toHaveValue("Mira waited in silence. The gate remained closed.");
  await expect(editor).toHaveText("Original chapter.");
  await page.getByRole("button", { name: "Accept into manuscript" }).click();
  await expect(editor).toContainText("The gate remained closed.");
  await expect(findings).toHaveAttribute("readonly", "");
});

test("plans, drafts, reviews, and accepts a chapter without writing before approval", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  const setupName = page.getByLabel("World name");
  const worldSwitcher = page.getByRole("button", { name: /Switch world:/ });
  await expect(setupName.or(worldSwitcher)).toBeVisible();
  if (await setupName.isVisible()) {
    await setupName.fill("Creative Flow World");
    await page.getByRole("button", { name: "Enter the workspace" }).click();
  }
  await page.getByRole("textbox", { name: "Work title" }).fill("The Harbor");
  await page.getByRole("button", { name: "Create and begin writing" }).click();
  await page.getByRole("button", { name: "Open writing assistant (full section)" }).click();

  const modelEndpoint = "http://127.0.0.1:4173/mock/chat/completions";
  const calls: string[] = [];
  await page.route(modelEndpoint, async (route) => {
    const request = route.request().postDataJSON() as { messages: Array<{ content: string }> };
    const system = request.messages[0]?.content ?? "";
    calls.push(system);
    const content = system.includes("story planner")
      ? "Goal: open the harbor gate. Beat 1: Mira arrives."
      : system.includes("fiction writer")
        ? "Mira waited by the harbor gate."
        : "Verdict: coherent with the supplied facts. No issues.";
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ choices: [{ finish_reason: "stop", message: { content } }] }) });
  });

  await page.getByRole("textbox", { name: "Chat completions endpoint" }).fill(modelEndpoint);
  await page.getByRole("textbox", { name: "Model name" }).fill("test-model");
  await page.getByRole("button", { name: "Plan → draft → review" }).click();
  await expect(page.getByRole("textbox", { name: "Editorial findings", exact: true })).toHaveValue("Verdict: coherent with the supplied facts. No issues.");
  await expect(page.getByRole("textbox", { name: "Editable candidate" })).toHaveValue("Mira waited by the harbor gate.");
  await expect(page.locator('[contenteditable="true"]')).not.toContainText("Mira waited by the harbor gate.");
  expect(calls).toHaveLength(3);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("candidate-light.png"), fullPage: true, animations: "disabled" });
  if (testInfo.project.name === "mobile-chromium") await page.getByRole("button", { name: "Manuscript", exact: true }).click();
  await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
  if (testInfo.project.name === "mobile-chromium") await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("candidate-dark.png"), fullPage: true, animations: "disabled" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "Accept into manuscript" }).click();
  await expect(page.locator('[contenteditable="true"]')).toContainText("Mira waited by the harbor gate.");
  await page.reload();
  await expect(page.locator('[contenteditable="true"]')).toContainText("Mira waited by the harbor gate.");
  await page.getByRole("button", { name: "Writing assistant (full section)", exact: true }).click();
  await expect(page.getByText("Accepted. The original section is available here until you clear this record.")).toBeVisible();
  await page.getByRole("button", { name: "Restore original section" }).click();
  await expect(page.locator('[contenteditable="true"]')).not.toContainText("Mira waited by the harbor gate.");
});

test("saves candidate edits, re-reviews them, and restores rich text from a portable backup", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop backup flow");
  await createWork(page);
  const editor = page.locator('[contenteditable="true"]');
  await editor.fill("Original paragraph.");
  await editor.press("Control+a");
  await editor.press("Control+b");
  await expect(editor.locator("strong")).toHaveText("Original paragraph.");
  const endpoint = "http://127.0.0.1:4173/mock/edit-review";
  const reviews: string[] = [];
  await page.route(endpoint, async (route) => {
    const request = route.request().postDataJSON() as { messages: Array<{ content: string }> };
    const system = request.messages[0].content;
    const content = system.includes("story planner") ? "Open the gate."
      : system.includes("fiction writer") ? "**Original paragraph.**\n\nMira arrived."
        : system.includes("fiction reviser") ? "**Original paragraph.**\n\nMira opened the gate."
          : "Review complete.";
    if (system.includes("continuity editor")) reviews.push(request.messages[1].content);
    await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { content } }] } });
  });
  await configure(page, endpoint);
  await page.getByRole("button", { name: "Plan → draft → review" }).click();
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeEnabled();
  const candidate = page.getByRole("textbox", { name: "Editable candidate" });
  await candidate.fill("");
  await expect(candidate).toBeVisible();
  await candidate.fill("**Original paragraph.**\n\nMira knocked on the gate.");
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeDisabled();
  await page.reload();
  await page.getByRole("button", { name: "Writing assistant (full section)", exact: true }).click();
  await expect(candidate).toHaveValue("**Original paragraph.**\n\nMira knocked on the gate.");
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeDisabled();
  await page.getByRole("button", { name: "Review candidate" }).click();
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeEnabled();
  expect(reviews[1]).toContain("Mira knocked on the gate.");
  await page.getByRole("button", { name: "Revise from findings" }).click();
  await expect(candidate).toHaveValue("**Original paragraph.**\n\nMira opened the gate.");
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeEnabled();
  expect(reviews).toHaveLength(3);
  expect(reviews[2]).toContain("Mira opened the gate.");
  await page.getByRole("button", { name: "Accept into manuscript" }).click();
  await expect(editor.locator("strong")).toHaveText("Original paragraph.");
  await page.goto("/settings");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export current world" }).click();
  const backup = await readFile(await (await download).path());
  const exported = JSON.parse(backup.toString());
  expect(exported.version).toBe(7);
  expect(exported.data.manuscripts.nodes[0].creativeRun.auditedCandidate).toContain("Mira opened the gate.");
  await page.goto("/manuscript");
  await editor.fill("Later author edit.");
  await page.goto("/settings");
  await page.locator("#ws-import-current-world").setInputFiles({ name: "creative-backup.json", mimeType: "application/json", buffer: backup });
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("The workspace was restored successfully.")).toBeVisible();
  await page.goto("/manuscript");
  await expect(editor).toContainText("Mira opened the gate.");
  await page.getByRole("button", { name: "Writing assistant (full section)", exact: true }).click();
  await page.getByRole("button", { name: "Restore original section" }).click();
  await expect(editor).not.toContainText("Mira opened the gate.");
  await expect(editor.locator("strong")).toHaveText("Original paragraph.");
});

test("resumes a stopped draft and retries a failed review without changing the original", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop recovery flow");
  await createWork(page);
  let releaseDraft!: () => void;
  const blockedDraft = new Promise<void>((resolve) => { releaseDraft = resolve; });
  let drafts = 0;
  let audits = 0;
  const endpoint = "http://127.0.0.1:4173/mock/recover";
  await page.route(endpoint, async (route) => {
    const system = route.request().postDataJSON().messages[0].content as string;
    if (system.includes("fiction writer") && ++drafts === 1) { await blockedDraft; await route.abort().catch(() => undefined); return; }
    if (system.includes("continuity editor") && ++audits === 1) { await route.fulfill({ status: 503, body: "Unavailable" }); return; }
    const content = system.includes("story planner") ? "Mira arrives." : system.includes("fiction writer") ? "Mira stood by the gate." : "Recovery review complete.";
    await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { content } }] } });
  });
  await configure(page, endpoint);
  await page.getByRole("button", { name: "Plan → draft → review" }).click();
  await expect(page.getByText("Writing a candidate…")).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  releaseDraft();
  await page.getByRole("button", { name: "Continue drafting" }).click();
  await expect(page.getByRole("alert")).toContainText("503");
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeDisabled();
  await page.getByRole("button", { name: "Review candidate" }).click();
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeEnabled();
  await expect(page.locator('[contenteditable="true"]')).not.toContainText("Mira stood by the gate.");
});

test("keeps an edited chapter safe from an older review result", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop creative flow");
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  const setupName = page.getByLabel("World name");
  await expect(setupName.or(page.getByRole("button", { name: /Switch world:/ }))).toBeVisible();
  if (await setupName.isVisible()) {
    await setupName.fill("Review World");
    await page.getByRole("button", { name: "Enter the workspace" }).click();
  }
  await page.getByRole("textbox", { name: "Work title" }).fill("The Gate");
  await page.getByRole("button", { name: "Create and begin writing" }).click();
  const editor = page.locator('[contenteditable="true"]');
  await editor.fill("Original chapter.");
  await page.getByRole("button", { name: "Open writing assistant (full section)", exact: true }).click();
  const modelEndpoint = "http://127.0.0.1:4173/mock/review";
  await page.route(modelEndpoint, async (route) => {
    const request = route.request().postDataJSON() as { messages: Array<{ content: string }> };
    const revision = request.messages[0]?.content.includes("fiction reviser");
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: revision ? "Revised chapter." : "Review: clarify the gate." } }] }) });
  });
  await page.getByRole("textbox", { name: "Chat completions endpoint" }).fill(modelEndpoint);
  await page.getByRole("textbox", { name: "Model name" }).fill("test-model");
  await page.getByRole("button", { name: "Review current text" }).click();
  await expect(page.getByRole("textbox", { name: "Editorial findings", exact: true })).toHaveValue("Review: clarify the gate.");
  await page.getByRole("button", { name: "Revise from findings" }).click();
  await expect(page.getByRole("textbox", { name: "Editable candidate" })).toHaveValue("Revised chapter.");
  await editor.fill("The author changed this chapter.");
  await expect(page.getByText("The section or its source material changed. Discard this run and create a fresh one before accepting it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept into manuscript" })).toBeDisabled();
  await expect(editor).toContainText("The author changed this chapter.");
});
