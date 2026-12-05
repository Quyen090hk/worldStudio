import { expect, test, type Page } from "@playwright/test";

async function localPath(page: Page) {
  return page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("test-local-workspace");
    const internal = await root.getDirectoryHandle(".world-studio");
    const manifest = JSON.parse(await (await (await internal.getFileHandle("readable-mirror.json")).getFile()).text()) as { files: { kind: string; path: string }[] };
    return manifest.files.find((file) => file.kind === "entry")!.path;
  });
}
async function editLocalFile(page: Page, path: string, before: string, after: string) {
  await page.evaluate(async ({ path, before, after }) => {
    let directory = await (await navigator.storage.getDirectory()).getDirectoryHandle("test-local-workspace");
    const segments = path.split("/"); const name = segments.pop()!;
    for (const segment of segments) directory = await directory.getDirectoryHandle(segment);
    const file = await directory.getFileHandle(name);
    const content = await (await file.getFile()).text();
    const stream = await file.createWritable();
    await stream.write(content.replace(before, after)); await stream.close();
  }, { path, before, after });
}

test("reviews real directory edits, persists settings and merges without overwriting prose", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
    Object.defineProperty(window, "showDirectoryPicker", { value: async () => (await navigator.storage.getDirectory()).getDirectoryHandle("test-local-workspace", { create: true }), configurable: true });
  });
  await page.goto("/manuscript");
  await page.getByLabel("World name", { exact: true }).fill("Local World");
  await page.getByRole("button", { name: "Enter the workspace" }).click();
  await expect(page.getByRole("button", { name: /Switch world:/ })).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = "/src/features/entries/stores/useEntryStore.ts";
    const { useEntryStore } = await import(modulePath);
    useEntryStore.getState().createEntry({ title: "Gate", type: "Location", summary: "A pass", tags: [], content: "Original prose" });
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Choose folder", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sync now", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sync now", exact: true }).click();
  await expect(page.getByText(/Synced to the local folder/)).toBeVisible();
  const path = await localPath(page);
  await editLocalFile(page, path, "Original prose", "Local **new prose**");
  await page.getByRole("button", { name: "Sync now", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review sync changes" })).toBeVisible();
  await page.getByText("Compare file contents", { exact: true }).click();
  await expect(page.locator("pre").filter({ hasText: "Local **new prose**" })).toBeVisible();
  await page.screenshot({ path: `artifacts.local/local-workspace-${test.info().project.name}.png`, fullPage: true });
  await page.getByRole("button", { name: "Apply choices and sync" }).click();
  await expect(page.getByRole("heading", { name: "Review sync changes" })).toHaveCount(0);
  await expect(page.getByText(/Synced to the local folder/)).toBeVisible();
  await page.getByLabel("Wait before auto sync").selectOption("15");
  await page.getByLabel("History backups to keep").selectOption("5");
  await page.reload();
  await expect(page.getByLabel("Wait before auto sync")).toHaveValue("15");
  await expect(page.getByLabel("History backups to keep")).toHaveValue("5");
  await page.goto("/entries");
  await page.getByRole("link", { name: /Gate/ }).first().click();
  await expect(page.locator(".rich-text-content")).toContainText("Local new prose");
  await expect(page.locator(".rich-text-content strong")).toHaveText("new prose");
});
