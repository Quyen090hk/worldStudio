import { expect, test, type Page } from "@playwright/test";

async function openWorkspace(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  await page.getByLabel("World name", { exact: true }).fill("Atelier Review");
  await page.getByRole("button", { name: "Enter the workspace", exact: true }).click();
  await expect(page.getByRole("button", { name: /Switch world/ })).toBeVisible();
}

test("supports gallery view, duplicate entry, timeline editing, and asset lightbox", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop interaction flow");
  await openWorkspace(page);

  await page.getByLabel("Work title", { exact: true }).fill("Chronicles");
  await page.getByRole("button", { name: "Create and begin writing", exact: true }).click();
  await page.getByRole("button", { name: "Focus mode", exact: true }).click();
  await expect(page.getByRole("button", { name: "Exit focus mode", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Focus mode", exact: true })).toBeVisible();

  await page.goto("/entries");
  await page.getByRole("button", { name: "New Entry", exact: true }).click();
  await page.getByPlaceholder("Entry title").fill("Aster Harbor");
  await page.getByRole("dialog", { name: "Create lore entry" }).getByRole("button", { name: "Create Entry", exact: true }).click();
  await page.getByRole("button", { name: "Gallery view", exact: true }).click();
  await page.getByRole("button", { name: "Duplicate Aster Harbor", exact: true }).click();
  await expect(page.getByText("Aster Harbor Copy", { exact: true })).toBeVisible();

  await page.goto("/timeline");
  await page.locator("summary").filter({ hasText: /^Add$/ }).click();
  await page.getByRole("button", { name: "Record event", exact: true }).click();
  await page.getByLabel("Event title", { exact: true }).fill("First Treaty");
  await page.getByLabel("Start year", { exact: true }).fill("10");
  await page.getByRole("button", { name: "Add to chronicle" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Event title", { exact: true }).fill("Grand Treaty");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Grand Treaty", exact: true })).toBeVisible();

  await page.locator("summary").filter({ hasText: /^Add$/ }).click();
  await page.getByRole("button", { name: "Define era", exact: true }).click();
  await page.getByLabel("Era name", { exact: true }).fill("Silver Age");
  await page.getByRole("button", { name: "Establish era", exact: true }).click();
  await page.getByRole("button", { name: "Silver Age", exact: true }).click();
  await page.getByLabel("Era name", { exact: true }).fill("Golden Age");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("button", { name: "Golden Age", exact: true })).toBeVisible();

  await page.goto("/assets");
  await page.locator('input[type="file"]').setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Harbor beacon ledger", "utf8"),
  });
  await page.getByRole("button", { name: "Preview notes.txt", exact: true }).click();
  const lightbox = page.getByRole("dialog");
  await expect(lightbox).toContainText("Harbor beacon ledger");
  await page.keyboard.press("Escape");
  await expect(lightbox).toHaveCount(0);
});

test("supports corkboard view, manuscript search jump, timeline chronology, graph layouts, and asset usage filtering", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Phase 2 workflow");
  await openWorkspace(page);

  await page.getByLabel("Work title", { exact: true }).fill("Atlas Draft");
  await page.getByRole("button", { name: "Create and begin writing", exact: true }).click();
  await page.getByRole("textbox").first().waitFor();
  await page.getByLabel("Filter sections…", { exact: true }).fill("Chapter");
  await page.getByRole("button", { name: "Corkboard", exact: true }).click();
  await expect(page.getByText(/01 ·/)).toBeVisible();
  await page.getByRole("button", { name: "Write", exact: true }).first().click();

  await page.goto("/entries");
  await page.getByRole("button", { name: "New Entry", exact: true }).click();
  await page.getByPlaceholder("Entry title").fill("Tidewatch Keep");
  await page.getByRole("dialog", { name: "Create lore entry" }).getByRole("button", { name: "Create Entry", exact: true }).click();
  await page.getByRole("button", { name: "Batch select", exact: true }).click();
  await page.getByText("Tidewatch Keep").first().click();
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();

  await page.keyboard.press("Control+k");
  const searchInput = page.getByRole("combobox");
  await searchInput.fill("Chapter One");
  await expect(page.getByRole("option", { name: /Chapter One/ })).toBeVisible();
  await page.getByRole("option", { name: /Chapter One/ }).first().click();
  await expect(page).toHaveURL(/\/manuscript/);

  await page.goto("/timeline");
  await page.locator("summary").filter({ hasText: /^Add$/ }).click();
  await page.getByRole("button", { name: "Record event", exact: true }).click();
  await page.getByLabel("Event title", { exact: true }).fill("Bell Founding");
  await page.getByLabel("Start year", { exact: true }).fill("42");
  await page.getByRole("button", { name: "Add to chronicle" }).click();
  await page.getByRole("button", { name: "Chronology", exact: true }).click();
  await expect(page.getByRole("button", { name: /Bell Founding/ })).toBeVisible();

  await page.goto("/graph");
  await page.getByRole("button", { name: "Circle", exact: true }).click();
  await expect(page.getByRole("button", { name: "Circle", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/assets");
  await page.locator('input[type="file"]').setInputFiles({
    name: "ledger.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Port manifest", "utf8"),
  });
  await page.getByRole("button", { name: /Unreferenced/ }).click();
  await expect(page.getByRole("heading", { name: "ledger.txt", exact: true })).toBeVisible();
});

test("boots cleanly when browser localStorage throws SecurityError", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop boot hardening flow");
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Access denied", "SecurityError");
      },
    });
  });

  await page.goto("/manuscript");
  await expect(page.getByRole("button", { name: /Enter the workspace|进入工作区/ })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("blocks stored XSS from backups, restores all bulk-deleted entries, clears batch state on world switch, and renders h1 headings", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop enterprise QA regression flow");
  await openWorkspace(page);

  await page.goto("/entries");
  for (const name of ["Alpha", "Beta", "Gamma"]) {
    await page.getByRole("button", { name: /New Entry|Create Entry/i }).first().click();
    await page.getByPlaceholder("Entry title").fill(name);
    await page.getByRole("dialog").getByRole("button", { name: "Create Entry", exact: true }).click();
  }
  await page.getByRole("button", { name: "Batch select", exact: true }).click();
  for (const name of ["Alpha", "Beta", "Gamma"]) {
    await page.getByText(name, { exact: true }).first().click();
  }
  await expect(page.getByText("3 selected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: /Undo/i }).first().click();
  for (const name of ["Alpha", "Beta", "Gamma"]) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }

  await page.getByRole("button", { name: "Batch select", exact: true }).click();
  await page.getByText("Alpha", { exact: true }).first().click();
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Switch world:/ }).click();
  await page.getByRole("button", { name: "Create world" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Clean Target World");
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Clean target world for isolation test");
  await page.getByRole("dialog").getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Switch world: Clean Target World" })).toBeVisible();
  await expect(page.getByText("1 selected", { exact: true })).toHaveCount(0);

  await page.goto("/settings");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export current world" }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  if (stream) {
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  }
  const backup = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
    data: { entries: Array<Record<string, unknown>> };
  };
  const now = new Date().toISOString();
  backup.data.entries.push({
    id: "xss-entry-1",
    title: "XSS Probe Entry",
    type: "Character",
    summary: "Security audit entry",
    content: '<img src="x" onerror="window.__xssExecuted = true"><p>Safe prose</p>',
    tags: [],
    createdAt: now,
    updatedAt: now,
  });
  await page.locator("#ws-import-current-world").setInputFiles({
    name: "xss-regression.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup), "utf8"),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("The workspace was restored successfully.")).toBeVisible();

  await page.goto("/entries/xss-entry-1");
  await expect(page.getByRole("heading", { name: "XSS Probe Entry" })).toBeVisible();
  expect(await page.evaluate(() => Boolean((window as unknown as { __xssExecuted?: boolean }).__xssExecuted))).toBe(false);

  for (const route of ["/map", "/timeline", "/graph", "/canvas", "/inspiration"]) {
    await page.goto(route);
    await expect(page.locator("h1")).toHaveCount(1);
  }
});

test("bounds 400-entry DOM with progressive windowing and ships valid PWA manifest", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop 400-entry stress & manifest flow");
  await openWorkspace(page);

  const manifestResponse = await page.request.get("/manifest.webmanifest");
  expect(manifestResponse.status()).toBe(200);
  const manifest = (await manifestResponse.json()) as { name?: string };
  expect(manifest.name).toBe("World Studio");

  await page.goto("/settings");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export current world" }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  if (stream) {
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  }
  const backup = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
    data: { entries: Array<Record<string, unknown>> };
  };
  const baseTime = Date.now();
  for (let i = 1; i <= 400; i++) {
    const iso = new Date(baseTime - i * 1000).toISOString();
    backup.data.entries.push({
      id: `stress-entry-${i}`,
      title: `Stress Entry ${String(i).padStart(3, "0")}`,
      type: "Character",
      summary: `Stress item summary ${i}`,
      content: `<p>Stress item body ${i}</p>`,
      tags: ["stress"],
      createdAt: iso,
      updatedAt: iso,
    });
  }

  await page.locator("#ws-import-current-world").setInputFiles({
    name: "stress-400.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup), "utf8"),
  });
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("The workspace was restored successfully.")).toBeVisible();

  await page.goto("/entries");
  await expect(page.locator("main article")).toHaveCount(60);
  const showMore = page.getByRole("button", { name: "Show more (340 remaining)", exact: true });
  await expect(showMore).toBeVisible();
  await showMore.click();
  await expect(page.locator("main article")).toHaveCount(120);

  await page.getByRole("searchbox", { name: "Search title, summary, content, tags..." }).fill("Stress Entry 399");
  await expect(page.locator("main article")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Stress Entry 399", exact: true })).toBeVisible();
});

test("keeps desktop power controls accessible on mobile with zero horizontal overflow", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile feature parity flow");
  await openWorkspace(page);

  await page.getByLabel("Work title", { exact: true }).fill("Mobile Chronicle");
  await page.getByRole("button", { name: "Create and begin writing", exact: true }).click();
  await page.getByRole("button", { name: "Focus mode", exact: true }).click();
  await expect(page.getByRole("button", { name: "Exit focus mode", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Exit focus mode", exact: true }).click();

  await page.goto("/graph");
  await page.getByRole("button", { name: "Toggle graph controls", exact: true }).click();
  const mobileGridLayout = page.getByRole("button", { name: "Grid", exact: true }).first();
  await expect(mobileGridLayout).toBeVisible();
  await mobileGridLayout.click();
  await expect(mobileGridLayout).toHaveAttribute("aria-pressed", "true");

  await page.goto("/timeline");
  await page.getByRole("button", { name: "Jump to year", exact: true }).click();
  const mobile100y = page.getByRole("button", { name: "100Y", exact: true }).last();
  await expect(mobile100y).toBeVisible();
  await mobile100y.click();

  await page.goto("/canvas");
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const minimapToggle = page.getByRole("button", { name: "Minimap", exact: true }).first();
  await expect(minimapToggle).toBeVisible();
  await minimapToggle.click();
  await expect(minimapToggle).toHaveAttribute("aria-pressed", "true");

  for (const route of ["/manuscript", "/graph", "/timeline", "/canvas"]) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("supports one book with multiple shared worlds, chapter world auto-switching, and interactive guide", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop multi-world manuscript & guide flow");
  await openWorkspace(page);

  await page.getByLabel("Work title", { exact: true }).fill("Book Alpha");
  await page.getByRole("button", { name: "Create and begin writing", exact: true }).click();

  await page.getByRole("button", { name: "Add world to this book", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Second Realm");
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Parallel world");
  await page.getByRole("dialog").getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Switch world: Second Realm", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Atelier Review", exact: true }).click();
  await expect(page.getByRole("button", { name: "Atelier Review", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Switch world: Atelier Review", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Chapter", exact: true }).click();
  const chapterInput = page.locator("aside form input");
  await chapterInput.fill("Chapter in Second Realm");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await page.getByRole("button", { name: "Section world", exact: true }).click();
  await page.getByRole("option", { name: "Second Realm", exact: true }).click();
  await expect(page.getByRole("button", { name: "Switch world: Second Realm", exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Chapter One/ }).first().click();
  await expect(page.getByRole("button", { name: "Section world", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Section world", exact: true }).click();
  await page.getByRole("option", { name: "Atelier Review", exact: true }).click();
  await expect(page.getByRole("button", { name: "Switch world: Atelier Review", exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Chapter in Second Realm/ }).first().click();
  await expect(page.getByRole("button", { name: "Switch world: Second Realm", exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Switch book:/ }).click();
  await page.getByRole("menu", { name: "Switch book" }).getByRole("button", { name: "New work" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Book Beta");
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("button", { name: "Switch book: Book Beta", exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Switch world:/ }).click();
  await page.getByRole("menuitemradio", { name: /Atelier Review/ }).click();
  await expect(page.getByRole("button", { name: "Switch world: Atelier Review", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Interactive guide", exact: true }).click();
  const guide = page.getByRole("dialog", { name: "Creator Guide" });
  await expect(guide).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(guide.getByText("Completed", { exact: true })).toBeVisible();
  await guide.getByRole("button", { name: "Close", exact: true }).click();
  await expect(guide).toHaveCount(0);
});
