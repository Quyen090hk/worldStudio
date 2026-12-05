import { expect, test, type Page } from "@playwright/test";

async function openWorkspace(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/settings");
  await page.getByLabel("World name", { exact: true }).fill("Import origin");
  await page.getByRole("button", { name: "Enter the workspace" }).click();
  await expect(page.getByRole("button", { name: /Switch world:/ })).toBeVisible();
  await page.goto("/settings");
}

test("selects same-name content files independently and persists only the chosen entry", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#ws-import-content").setInputFiles([
    { name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Alpha\nFirst file.") },
    { name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Beta\nSecond file.") },
  ]);
  await expect(page.getByRole("button", { name: "Import 2 selected", exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "Select Alpha", exact: true }).uncheck();
  await expect(page.getByRole("checkbox", { name: "Select Beta", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Import 1 selected", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("Imported 1 entries.", { exact: true })).toBeVisible();
  await page.reload();
  const titles = await page.evaluate(async () => {
    const path = "/src/features/entries/stores/useEntryStore.ts";
    const { useEntryStore } = await import(path);
    await useEntryStore.persist.rehydrate();
    return useEntryStore.getState().entries.map((entry: { title: string }) => entry.title);
  });
  expect(titles).toEqual(["Beta"]);
});

test("clears an import preview when switching worlds", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#ws-import-content").setInputFiles({ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Origin-only note\nProse.") });
  await expect(page.getByRole("heading", { name: "Review entries" })).toBeVisible();
  await page.evaluate(async () => {
    const path = "/src/features/world/worldWorkspace.ts";
    const { createWorld } = await import(path);
    await createWorld("Import destination", "");
  });
  await expect(page.getByRole("button", { name: /Switch world: Import destination/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Review entries" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Import 1 selected/ })).toHaveCount(0);
});

test("ignores content files that finish reading after switching worlds", async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => {
    const original = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === "slow.md") await new Promise<void>((resolve) => {
        Object.assign(window, { finishContentRead: resolve });
      });
      return original.call(this);
    };
  });
  await page.locator("#ws-import-content").setInputFiles({ name: "slow.md", mimeType: "text/markdown", buffer: Buffer.from("# Delayed origin note\nProse.") });
  await expect(page.getByText("Reading…", { exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const path = "/src/features/world/worldWorkspace.ts";
    const { createWorld } = await import(path);
    await createWorld("Import destination", "");
    (window as unknown as { finishContentRead: () => void }).finishContentRead();
  });
  await expect(page.getByRole("button", { name: /Switch world: Import destination/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Review entries" })).toHaveCount(0);
  await expect(page.getByText("Delayed origin note", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Choose content files" })).toBeEnabled();
});

test("search closes from a keyboard-focused result and opens entries when history storage fails", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openWorkspace(page);
  await page.evaluate(async () => {
    const path = "/src/features/entries/stores/useEntryStore.ts";
    const { useEntryStore } = await import(path);
    useEntryStore.getState().createEntry({ title: "Search destination", type: "Location", summary: "", content: "", tags: [] });
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "world-studio.recent-searches") throw new DOMException("Quota exceeded", "QuotaExceededError");
      original.call(this, key, value);
    };
  });
  const search = page.getByRole("combobox", { name: "Search entries, markers, events, or assets…" });
  await search.fill("Search destination");
  const result = page.getByRole("option", { name: /Search destination/ });
  await result.focus();
  await result.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await search.press("Control+k");
  await search.fill("Search destination");
  await page.getByRole("option", { name: /Search destination/ }).click();
  await expect(page.getByRole("heading", { name: "Search destination", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
