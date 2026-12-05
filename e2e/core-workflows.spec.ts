import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("world-studio-locale", "en-US");
    window.sessionStorage.setItem("world-studio-opening-shown", "true");
  });
});

async function openWorkspace(page: Page, path = "/manuscript") {
  await page.goto("/manuscript");
  const setupName = page.getByLabel("World name");
  const worldSwitcher = page.getByRole("button", { name: /Switch world:/ });
  await expect(setupName.or(worldSwitcher)).toBeVisible();
  if (await setupName.isVisible()) {
    await setupName.fill("Browser Test World");
    await page.getByRole("button", { name: "Enter the workspace" }).click();
    await expect(worldSwitcher).toBeVisible();
  }
  if (path !== "/manuscript") await page.goto(path);
}

test("creates an entry, edits its notes, and keeps them after reload", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop authoring flow");
  const title = `Browser entry ${Date.now()}`;
  const notes = "A browser-authored note that must survive a full page reload.";

  await openWorkspace(page);
  await page.getByRole("button", { name: "New Entry" }).click();
  await page.getByPlaceholder("Entry title").fill(title);
  await page.getByRole("dialog", { name: "Create lore entry" }).getByRole("textbox", { name: "Summary" }).fill("Created by the core browser workflow.");
  await page.getByRole("button", { name: "Create Entry" }).click();
  await expect(page.getByRole("dialog", { name: "Create lore entry" })).toBeHidden();

  await page.goto("/entries");
  await page.getByText(title, { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.getByRole("button", { name: "Edit Notes" }).click();
  const editor = page.locator('[contenteditable="true"]');
  await expect(editor).toBeVisible();
  await editor.fill(notes);
  await page.getByRole("button", { name: "Done" }).click();

  await page.reload();
  await expect(page.getByText(notes, { exact: true })).toBeVisible();
});

test("converts structured plain-text HTML when pasted into the editor", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop editor flow");
  const title = `Pasted document ${Date.now()}`;

  await openWorkspace(page);
  await page.getByRole("button", { name: "New Entry" }).click();
  await page.getByPlaceholder("Entry title").fill(title);
  await page.getByRole("button", { name: "Create Entry" }).click();
  await expect(page.getByRole("dialog", { name: "Create lore entry" })).toBeHidden();
  await page.goto("/entries");
  await page.getByText(title, { exact: true }).first().click();
  await page.getByRole("button", { name: "Edit Notes" }).click();

  const editor = page.locator('[contenteditable="true"]');
  await expect(editor).toBeVisible();
  await editor.focus();
  await page.evaluate(() => {
    const event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: new DataTransfer(),
    });
    event.clipboardData?.setData("text/plain", "<h2>Imported heading</h2><p>Imported body</p>");
    document.activeElement?.dispatchEvent(event);
  });

  await expect(editor.locator("h2")).toHaveText("Imported heading");
  await expect(editor.locator("p")).toContainText("Imported body");
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Imported heading" })).toBeVisible();
});

test("offers a newer recoverable entry draft after reload", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop recovery flow");
  await openWorkspace(page);
  await page.getByRole("button", { name: "New Entry" }).click();
  await page.getByPlaceholder("Entry title").fill("Draft recovery test");
  await page.getByRole("button", { name: "Create Entry" }).click();
  await expect(page.getByRole("dialog", { name: "Create lore entry" })).toBeHidden();
  await page.goto("/entries");
  await page.getByText("Draft recovery test", { exact: true }).first().click();
  const entryId = new URL(page.url()).pathname.split("/").at(-1)!;

  await page.evaluate(async (id) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("world-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("entry-drafts", "readwrite");
      transaction.objectStore("entry-drafts").put({
        entryId: id,
        content: "<p>Recovered from the local draft.</p>",
        updatedAt: "2099-01-01T00:00:00.000Z",
      }, id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  }, entryId);

  await page.reload();
  await page.getByRole("button", { name: "Restore draft" }).click();
  await expect(page.locator('[contenteditable="true"]')).toContainText("Recovered from the local draft.");
});

test("exports the active world as a backup", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop backup flow");
  await openWorkspace(page, "/settings");

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export current world" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.json$/i);
});

test("creates and activates another world", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop multi-world flow");
  const worldName = `Browser World ${Date.now()}`;

  await openWorkspace(page);
  await page.getByRole("button", { name: /Switch world:/ }).click();
  await page.getByRole("button", { name: "Create world" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill(worldName);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("A world created by an end-to-end browser test.");
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(page.getByRole("button", { name: `Switch world: ${worldName}` })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: `Switch world: ${worldName}` })).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("button", { name: `Duplicate ${worldName}` }).click();
  await expect(page.getByRole("button", { name: `Archive ${worldName} Copy` })).toBeVisible();
  await page.getByRole("button", { name: `Archive ${worldName} Copy` }).click();
  await page.reload();
  await page.getByRole("button", { name: "Show archived" }).click();
  await expect(page.getByRole("button", { name: `Restore ${worldName} Copy` })).toBeVisible();
});

test("keeps a duplicated world's asset after restoring the original world", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop backup flow");
  await openWorkspace(page, "/settings");
  const backupDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export current world" }).click();
  const blankBackup = await readFile(await (await backupDownload).path());

  await page.goto("/assets");
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "shared-resource.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("The duplicate must retain this file."),
  });
  await expect(page.getByRole("heading", { name: "shared-resource.txt" })).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Duplicate Browser Test World" }).click();
  await expect(page.getByRole("button", { name: "Archive Browser Test World Copy" })).toBeVisible();

  await page.locator("#ws-import-current-world").setInputFiles({
    name: "blank-world.json",
    mimeType: "application/json",
    buffer: blankBackup,
  });
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("The workspace was restored successfully.")).toBeVisible();
  await page.getByRole("button", { name: /Switch world:/ }).click();
  await page.getByRole("menuitemradio", { name: /Browser Test World Copy/ }).click();
  await expect(page.getByRole("button", { name: "Switch world: Browser Test World Copy" })).toBeVisible();

  await page.goto("/assets");
  const assetDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download shared-resource.txt" }).click();
  expect(await readFile(await (await assetDownload).path(), "utf8")).toBe("The duplicate must retain this file.");
});

test("unknown routes show a recoverable not-found page", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "One route assertion is sufficient");
  await openWorkspace(page, "/this-route-does-not-exist");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("mobile navigation exposes worlds, modules, language, and theme", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile navigation flow");
  await openWorkspace(page);

  const worldSwitcher = page.getByRole("button", { name: /Switch world:/ });
  await expect(worldSwitcher).toBeVisible();
  await worldSwitcher.click();
  await expect(page.getByRole("menu", { name: "Switch world" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Manuscript" }).click();
  await expect(page.getByRole("menu", { name: "Primary navigation" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Language" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("keeps manuscript chapters separate after switching and reloading", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop writing flow");
  await openWorkspace(page);

  await page.getByRole("textbox", { name: "Work title" }).fill("Chapter isolation test");
  await page.getByRole("button", { name: "Create and begin writing" }).click();
  const editor = page.locator('[contenteditable="true"]');
  await expect(editor).toBeVisible();
  await editor.fill("Text from the first chapter.");

  await page.getByRole("button", { name: "Chapter", exact: true }).click();
  await page.locator("aside input").fill("Chapter Two");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(editor).not.toContainText("Text from the first chapter.");
  await editor.fill("Text from the second chapter.");

  await page.getByRole("button", { name: "Chapter One", exact: true }).click();
  await expect(editor).toContainText("Text from the first chapter.");
  await expect(editor).not.toContainText("Text from the second chapter.");
  await page.reload();
  await expect(editor).toContainText("Text from the first chapter.");
  await page.getByRole("button", { name: "Chapter Two", exact: true }).click();
  await expect(editor).toContainText("Text from the second chapter.");
});

test("opens the matching asset from global search", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop search flow");
  await openWorkspace(page, "/assets");
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "atlas-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("An asset for the search workflow."),
  });
  await expect(page.getByRole("heading", { name: "atlas-notes.txt" })).toBeVisible();

  await page.getByRole("combobox", { name: /Search entries/ }).fill("atlas-notes");
  await page.getByRole("option", { name: /atlas-notes\.txt/ }).click();
  await expect(page).toHaveURL(/\/assets\?asset=/);
  await expect(page.locator("article:focus")).toContainText("atlas-notes.txt");
});

test("opens an unlinked timeline record from search while already on the timeline", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop timeline flow");
  const title = `Timeline search ${Date.now()}`;
  await openWorkspace(page, "/timeline");
  await page.getByText("Add", { exact: true }).click();
  await page.getByRole("button", { name: "Record event" }).click();
  await page.getByLabel("Event title").fill(title);
  await page.getByRole("button", { name: "Add to chronicle" }).click();
  await expect(page.locator("aside").getByRole("heading", { name: title })).toBeVisible();
  await page.locator("aside").getByRole("button", { name: "Close" }).click();

  await page.getByRole("combobox", { name: /Search entries/ }).fill(title);
  await page.getByRole("option", { name: new RegExp(title) }).click();
  await expect(page).toHaveURL(/\/timeline\?item=/);
  await expect(page.locator("aside").getByRole("heading", { name: title })).toBeVisible();
});
