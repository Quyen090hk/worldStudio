import { expect, test, type Page } from "@playwright/test";

async function createWorld(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "zh-CN");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  await page.getByLabel("世界名称").fill("地图完成度检查");
  await page.getByRole("button", { name: "进入工作区" }).click();
  await expect(page.getByRole("button", { name: /切换世界/ })).toBeVisible();
}

test("switches and creates maps after opening a linked map", async ({ page }) => {
  await createWorld(page);
  const firstId = await page.evaluate(async () => {
    const { useMapStore } = await import("/src/features/map/stores/useMapStore.ts");
    const first = useMapStore.getState().createMap("链接地图", "Region");
    useMapStore.getState().createMap("切换目标", "City");
    return first;
  });
  await page.goto(`/map?map=${firstId}&marker=missing`);
  await expect(page.locator(".ws-workbench-name")).toHaveText("链接地图");
  await page.getByRole("button", { name: /切换目标 城市/ }).click();
  await expect(page.locator(".ws-workbench-name")).toHaveText("切换目标");
  await expect(page).toHaveURL(/\/map$/);
  await page.reload();
  await expect(page.locator(".ws-workbench-name")).toHaveText("切换目标");

  await page.goto(`/map?map=${firstId}`);
  await page.getByRole("button", { name: "新建地图", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("新建目标");
  await page.getByRole("dialog").getByRole("button", { name: "创建", exact: true }).click();
  await expect(page.locator(".ws-workbench-name")).toHaveText("新建目标");
  await expect(page).toHaveURL(/\/map$/);
});

test("uploads and replaces map artwork with a reloadable image", async ({ page }) => {
  await createWorld(page);
  await page.goto("/map");
  const artwork = await page.evaluate(async () => {
    const make = (width: number, color: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = 80;
      const context = canvas.getContext("2d")!;
      context.fillStyle = color; context.fillRect(0, 0, width, 80);
      return canvas.toDataURL("image/png").split(",")[1];
    };
    return [make(100, "#668844"), make(200, "#446688")];
  });
  const input = page.locator('input[type="file"][accept="image/*"]');
  await input.setInputFiles({ name: "original.png", mimeType: "image/png", buffer: Buffer.from(artwork[0], "base64") });
  const image = page.getByRole("img", { name: "地图完成度检查", exact: true });
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(100);
  await input.setInputFiles({ name: "replacement.png", mimeType: "image/png", buffer: Buffer.from(artwork[1], "base64") });
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(200);
  await page.reload();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(200);
});
