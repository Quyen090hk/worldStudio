import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop appearance and loading flow");
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    if (!localStorage.getItem("world-studio-theme")) localStorage.setItem("world-studio-theme", "light");
  });
});

async function openWorkspace(page: Page) {
  await page.goto("/manuscript");
  await page.getByLabel("World name", { exact: true }).fill("The mist atlas");
  await page.getByRole("button", { name: "Enter the workspace", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();
}

test("desktop navigation keeps active state and drafts across appearance changes", async ({ page }) => {
  await openWorkspace(page);
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await page.getByLabel("Work title", { exact: true }).fill("Letters from the mist");
  await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
  await expect(page.getByLabel("Work title", { exact: true })).toHaveValue("Letters from the mist");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  for (const width of [1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const box = (await nav.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const overflow = await nav.evaluate((element) => element.scrollWidth > element.clientWidth);
    expect(overflow).toBe(false);
  }
  await nav.getByRole("link", { name: "Entries", exact: true }).click();
  await expect(nav.getByRole("link", { name: "Entries", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "New Entry", exact: true }).click();
  await page.getByPlaceholder("Entry title").fill("The cartographer");
  await page.getByRole("dialog", { name: "Create lore entry" }).getByRole("button", { name: "Create Entry", exact: true }).click();
  await page.getByText("The cartographer", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "The cartographer", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Entries", exact: true })).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { name: "The cartographer", exact: true })).toBeVisible();
});

test("a slow first launch shows a shell and becomes usable without a launch gate", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/src/main.tsx*", async (route) => { await gate; await route.continue(); });
  await page.goto("/manuscript", { waitUntil: "commit" });
  try {
    const boot = page.locator("#workspace-boot");
    await expect(boot).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText("Opening your workspace…", { exact: true })).toBeVisible();
    await expect.poll(() => boot.evaluate((element) => Number(getComputedStyle(element).opacity))).toBe(1);
  } finally { release(); }
  await expect(page.getByLabel("World name", { exact: true })).toBeEditable();
  await expect(page.locator("#workspace-boot")).toHaveCount(0);
});

test("a failed application download offers a working retry", async ({ page }) => {
  const mainRoute = "**/src/main.tsx*";
  await page.route(mainRoute, (route) => route.abort("failed"));
  await page.goto("/manuscript");
  await expect(page.getByText("Your workspace could not be opened. Please try again.", { exact: true })).toBeVisible();
  await expect(page.locator("#workspace-boot")).toHaveAttribute("aria-busy", "false");
  await page.unroute(mainRoute);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByLabel("World name", { exact: true })).toBeEditable();
  await expect(page.locator("#workspace-boot")).toHaveCount(0);
});

test("slow tool loading keeps navigation available and an abandoned load cannot replace the next page", async ({ page }, testInfo) => {
  await openWorkspace(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/src/features/map/MapPage.tsx*", async (route) => { await gate; await route.continue(); });
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await nav.getByRole("link", { name: "Map", exact: true }).click();
  try {
    await expect(page).toHaveURL(/\/map$/);
    await expect(page.locator("[data-workspace-loading]")).toBeVisible();
    await expect.poll(() => page.locator("[data-workspace-loading]").evaluate((element) => Number(getComputedStyle(element).opacity))).toBe(1);
    await testInfo.attach("tool-loading", { body: await page.screenshot(), contentType: "image/png" });
    await nav.getByRole("link", { name: "Entries", exact: true }).click();
    await expect(page.getByRole("button", { name: "Create Entry", exact: true })).toBeVisible();
  } finally { release(); }
  await expect(page).toHaveURL(/\/entries$/);
  await expect(page.locator("[data-workspace-loading]")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Entries", exact: true })).toHaveAttribute("aria-current", "page");
});

test("reduced motion removes decorative loading and navigation movement", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWorkspace(page);
  await expect.poll(() => page.locator(".ws-motion-page").evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await nav.getByRole("link", { name: "Entries", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Create Entry", exact: true })).toBeVisible();
  expect(await page.locator(".ws-workspace-tab-marker").evaluate((element) => element.getAnimations().length)).toBe(0);
  await page.getByRole("button", { name: "New Entry", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Create lore entry" });
  await expect(drawer).toBeVisible();
  await expect.poll(() => drawer.evaluate((element) => getComputedStyle(element).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  await drawer.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(drawer).toBeHidden();
});

test("the editor loads within the writing surface and preserves the first written paragraph", async ({ page }) => {
  await openWorkspace(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/src/features/entries/components/RichTextEditor.tsx*", async (route) => { await gate; await route.continue(); });
  await page.getByLabel("Work title", { exact: true }).fill("The mist letters");
  await page.getByRole("button", { name: "Create and begin writing", exact: true }).click();
  try {
    await expect(page.getByRole("status", { name: "Loading editor", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Chapter", exact: true })).toBeEnabled();
  } finally { release(); }
  const editor = page.locator('[contenteditable="true"]');
  await editor.fill("The harbor bells rang through the morning mist.");
  await page.reload();
  await expect(page.locator('[contenteditable="true"]')).toContainText("The harbor bells rang through the morning mist.");
});
