import { expect, test, type Page } from "@playwright/test";

async function createWorld(page: Page, locale = "en-US") {
  await page.addInitScript((language) => {
    localStorage.setItem("world-studio-locale", language);
    sessionStorage.setItem("world-studio-opening-shown", "true");
  }, locale);
  await page.goto("/manuscript");
  await page.getByLabel(locale === "zh-CN" ? "世界名称" : "World name").fill("UX World");
  await page.getByRole("button", { name: locale === "zh-CN" ? "进入工作区" : "Enter the workspace" }).click();
  await expect(page.getByRole("button", { name: /Switch world:|切换世界/ })).toBeVisible();
}

test("keeps entry changes through nested Escape, cancellation and blocked background shortcuts", async ({ page }) => {
  await createWorld(page);
  const newEntry = page.getByRole("button", { name: "New Entry", exact: true });
  await newEntry.click();
  const drawer = page.getByRole("dialog", { name: "Create lore entry" });
  const title = drawer.getByPlaceholder("Entry title");
  await expect(title).toBeFocused();
  await title.fill("Unsaved role");
  const browserDialog = page.waitForEvent("dialog");
  const reloadAttempt = page.evaluate(() => window.location.reload());
  const leaveWarning = await browserDialog;
  expect(leaveWarning.type()).toBe("beforeunload");
  await leaveWarning.dismiss();
  await reloadAttempt;
  await expect(title).toHaveValue("Unsaved role");
  const portrait = drawer.getByRole("button", { name: "Portrait", exact: true });
  await portrait.click();
  const picker = page.getByRole("dialog", { name: "Choose from the asset library" });
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("searchbox")).toBeFocused();
  await picker.getByRole("button").last().focus();
  await page.keyboard.press("Tab");
  await expect(picker.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(title).toHaveValue("Unsaved role");
  await expect(portrait).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
  expect(await page.evaluate(() => document.getElementById("main-content")?.closest("[inert]") !== null)).toBe(true);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("search")).toHaveCount(0);
  await expect(portrait).toBeFocused();

  const warning = page.getByRole("dialog", { name: "Keep your unsaved changes?" });
  await page.keyboard.press("Escape");
  await expect(warning).toBeVisible();
  await expect(warning.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(warning).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(title).toHaveValue("Unsaved role");
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");

  await drawer.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Cancel", exact: true }).click();
  await drawer.getByRole("button", { name: "Close drawer" }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.mouse.click(0, 0);
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Discard changes" }).click();
  await expect(drawer).toBeHidden();
  await expect(newEntry).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  expect(await page.evaluate(() => document.querySelectorAll("[data-entry-drawer-background][inert]").length)).toBe(0);

  await newEntry.click();
  await expect(title).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(warning).toBeHidden();
});

test("returns from a delete confirmation without closing the editor and saves the retained change", async ({ page }) => {
  await createWorld(page);
  await page.getByRole("button", { name: "New Entry", exact: true }).click();
  await page.getByPlaceholder("Entry title").fill("Modal role");
  await page.getByRole("button", { name: "Create Entry", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/entries");
  await page.getByRole("button", { name: "Edit Modal role", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Modal role", exact: true });
  await drawer.getByPlaceholder("Entry title").fill("Retained role");
  await drawer.getByRole("button", { name: "Delete", exact: true }).click();
  const confirmation = page.getByRole("dialog").filter({ hasText: 'Delete "Modal role"?' });
  await expect(confirmation).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByPlaceholder("Entry title")).toHaveValue("Retained role");
  await drawer.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expect(drawer).toBeHidden();
  await page.reload();
  await expect(page.getByRole("link", { name: "Retained role", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit Retained role", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Retained role", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("keeps Chinese controls readable and named across all modules and the smallest phone width", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("world-studio.recent-searches", '{"invalid":true}'));
  if (testInfo.project.name === "mobile-chromium") await page.setViewportSize({ width: 320, height: 851 });
  await createWorld(page, "zh-CN");
  const modules = [
    ["manuscript", "作品名称"], ["entries", "搜索标题、摘要、正文、标签……"],
    ["map", "搜索此地图……"], ["graph", "搜索条目……"],
    ["timeline", "搜索编年史……"], ["canvas", "添加便签"],
    ["assets", "搜索名称、文件类型或标签……"], ["inspiration", "换一句"], ["settings", "保存世界资料"],
  ];
  for (const [route, ready] of modules) {
    await page.goto(`/${route}`);
    if (["manuscript", "entries", "map", "graph", "timeline", "assets"].includes(route)) await expect(page.getByLabel(ready, { exact: true })).toBeVisible();
    else await expect(page.getByRole("button", { name: ready, exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route).toBe(true);
    if (route === "manuscript") {
      const nameField = (await page.getByLabel(ready).boundingBox())!;
      expect(nameField.y + nameField.height).toBeLessThan(page.viewportSize()!.height);
    }
    if (route === "graph" || route === "timeline") {
      const controls = page.locator("div.ws-floating-control").filter({ has: page.getByRole("button", { name: route === "graph" ? "适应视图" : "适应编年视图", exact: true }) });
      const metrics = await controls.evaluate((element) => ({ width: element.clientWidth, scrollWidth: element.scrollWidth, buttons: [...element.querySelectorAll("button")].map((button) => ({ height: button.clientHeight, contentHeight: button.scrollHeight })) }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.width);
      for (const button of metrics.buttons) expect(button.contentHeight).toBeLessThanOrEqual(button.height);
      await testInfo.attach(`${route}-controls`, { body: await controls.screenshot(), contentType: "image/png" });
    }
  }
  await page.getByRole("button", { name: "新建条目", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "创建世界条目" });
  await expect(drawer.getByRole("button", { name: "导入卡片文件夹" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "选择配置与 PNG" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("authors a canvas note, timeline event and map marker and keeps each after reload", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  if (testInfo.project.name === "mobile-chromium") await page.setViewportSize({ width: 320, height: 851 });
  await createWorld(page);
  await page.goto("/canvas");
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  await page.getByPlaceholder("Note title").fill("Canvas memory");
  await page.getByPlaceholder("Write an idea, question, scene, or reminder…").fill("The bridge appears at sunrise.");
  await page.reload();
  await expect(page.getByPlaceholder("Note title")).toHaveValue("Canvas memory");
  await expect(page.getByPlaceholder("Write an idea, question, scene, or reminder…")).toHaveValue("The bridge appears at sunrise.");
  await page.getByRole("button", { name: "Clear canvas", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByPlaceholder("Note title")).toHaveValue("Canvas memory");

  await page.goto("/timeline");
  await page.locator("summary").filter({ hasText: /^Add$/ }).click();
  await page.getByRole("button", { name: "Record event", exact: true }).click();
  await page.getByLabel("Event title", { exact: true }).fill("Founding day");
  await page.getByLabel("Start year", { exact: true }).fill("24");
  await page.getByRole("button", { name: "Add to chronicle" }).click();
  await page.reload();
  await expect(page.getByText("Founding day", { exact: true }).first()).toBeVisible();

  await page.goto("/map");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 400;
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = "#b3c3b0"; paint.fillRect(0, 0, 640, 400);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.locator('input[type="file"]').setInputFiles({ name: "atlas.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByRole("button", { name: "Place marker", exact: true }).click();
  await page.locator(".ws-viewport").click({ position: { x: 100, y: 180 } });
  const markerTitle = page.locator("aside").last().locator('input:not([type="number"])');
  await markerTitle.fill("Sunrise bridge");
  const panel = page.locator("aside").last();
  await testInfo.attach("map-marker-editor", { body: await panel.screenshot(), contentType: "image/png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.reload();
  const search = page.getByLabel("Search this map...");
  await search.fill("Sunrise bridge");
  await expect(page.locator('.ws-viewport button').filter({ hasText: "Sunrise bridge" })).toHaveCount(1);
  expect(await page.getByRole("img", { name: "UX World", exact: true }).evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(640);
});

test("opens the workspace and navigates while the optional font service does not respond", async ({ page }) => {
  // Leave the request unanswered to model a stalled font service, rather than a fast error.
  await page.route("https://fonts.googleapis.com/**", () => {});
  const fontRequest = page.waitForRequest("https://fonts.googleapis.com/**");
  await createWorld(page);
  await fontRequest;
  await page.goto("/entries", { timeout: 8_000 });
  await expect(page.getByRole("searchbox", { name: "Search title, summary, content, tags..." })).toBeVisible();
  await page.getByRole("button", { name: "New Entry", exact: true }).click();
  const title = page.getByPlaceholder("Entry title");
  await expect(title).toBeFocused();
  await title.fill("Offline role");
  await page.getByRole("dialog", { name: "Create lore entry" }).getByRole("button", { name: "Create Entry", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload({ timeout: 8_000 });
  await expect(page.getByRole("link", { name: "Offline role", exact: true })).toBeVisible();
});
