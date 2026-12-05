import { expect, test, type Page } from "@playwright/test";

async function openWorkspace(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  await page.getByLabel("World name", { exact: true }).fill("Design review");
  await page.getByRole("button", { name: "Enter the workspace", exact: true }).click();
}

test("a slow entry editor can be cancelled and restores the initiating control", async ({ page }) => {
  await openWorkspace(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/src/features/entries/components/EntryDrawer.tsx*", async (route) => { await pending; await route.continue(); });
  const trigger = page.getByRole("button", { name: "New Entry", exact: true });
  await trigger.click();
  try {
    await expect(page.getByRole("status", { name: "Opening entry editor…", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close drawer", exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => document.querySelectorAll("[data-entry-drawer-background][inert]").length)).toBe(0);
  } finally { release(); }
  await trigger.click();
  await expect(page.getByPlaceholder("Entry title", { exact: true })).toBeFocused();
});

test("a failed entry download offers a close action without disabling the workspace", async ({ page }) => {
  await openWorkspace(page);
  await page.route("**/src/features/entries/components/EntryDrawer.tsx*", (route) => route.abort("failed"));
  const trigger = page.getByRole("button", { name: "New Entry", exact: true });
  await trigger.click();
  await expect(page.getByRole("alert")).toContainText("The entry editor could not be loaded.");
  await page.getByRole("button", { name: "Close drawer", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByLabel("Work title", { exact: true })).toBeEditable();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
});

test("editor menus support selection, Home and End, and return keyboard focus", async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel("Work title", { exact: true }).fill("The harbor letters");
  await page.getByRole("button", { name: "Create and begin writing", exact: true }).click();
  const trigger = page.getByRole("button", { name: "Block style", exact: true });
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  const options = page.getByRole("listbox", { name: "Block style", exact: true }).getByRole("option");
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(options.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(options.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(await trigger.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("0px");
  expect(await trigger.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
});
