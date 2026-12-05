import { expect, test, type Page } from "@playwright/test";

async function createWorld(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "zh-CN");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  await page.getByLabel("世界名称").fill("地图检查");
  await page.getByRole("button", { name: "进入工作区" }).click();
  await expect(page.getByRole("button", { name: /切换世界/ })).toBeVisible();
}

test("cancels map creation and accepts a displayed Chinese scale plus layer rename/delete", async ({ page }) => {
  await createWorld(page);
  await page.goto("/map");
  await page.getByRole("button", { name: "新建地图", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("不要创建");
  await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.getByRole("button", { name: /不要创建/ })).toHaveCount(0);
  await page.getByRole("button", { name: "新建地图", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("北境城市");
  await page.getByRole("dialog").getByRole("button", { name: "城市", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "创建", exact: true }).click();
  await expect(page.getByRole("button", { name: /北境城市 城市/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /北境城市 城市/ })).toBeVisible();

  await page.getByRole("tab", { name: "图层", exact: true }).click();
  await page.getByRole("button", { name: "图层名称", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("航道");
  await page.getByRole("dialog").getByRole("button", { name: "创建", exact: true }).click();
  const layerInputs = page.getByRole("textbox", { name: "重命名图层", exact: true });
  await expect(layerInputs).toHaveCount(2);
  await layerInputs.nth(1).fill("海上航道");
  await expect(layerInputs.nth(1)).toHaveValue("海上航道");
  await page.getByRole("button", { name: "删除图层", exact: true }).nth(1).click();
  await page.getByRole("dialog").getByRole("button", { name: "删除", exact: true }).click();
  await expect(layerInputs).toHaveCount(1);
});

test("ignores a previous map image that finishes loading after a map switch", async ({ page }) => {
  await createWorld(page);
  const maps = await page.evaluate(async () => {
    const { useMapStore } = await import("/src/features/map/stores/useMapStore.ts");
    const { saveMapImage } = await import("/src/features/map/utils/mapImageStorage.ts");
    const slow = useMapStore.getState().createMap("迟到地图", "Region");
    const fast = useMapStore.getState().createMap("当前地图", "City");
    const image = async (width: number) => {
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = 80;
      const context = canvas.getContext("2d")!; context.fillStyle = "#446688"; context.fillRect(0, 0, width, 80);
      return new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));
    };
    await saveMapImage(slow, await image(240)); await saveMapImage(fast, await image(120));
    useMapStore.getState().setActiveMap(slow);
    return { slow, fast };
  });
  await page.addInitScript((slowId) => {
    const nativeGet = IDBObjectStore.prototype.get;
    const descriptor = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess")!;
    const control = window as unknown as { delayedMapReady: boolean; releaseMapRead?: () => void };
    IDBObjectStore.prototype.get = function (query) {
      const request = nativeGet.call(this, query);
      if (this.name === "map-images" && query === slowId) {
        Object.defineProperty(request, "onsuccess", {
          set(handler: (this: IDBRequest, event: Event) => unknown) {
            descriptor.set!.call(request, (event: Event) => {
              control.delayedMapReady = true;
              control.releaseMapRead = () => { handler.call(request, event); };
            });
          },
        });
      }
      return request;
    };
  }, maps.slow);
  await page.goto("/map");
  await expect.poll(() => page.evaluate(() => (window as unknown as { delayedMapReady: boolean }).delayedMapReady)).toBe(true);
  await page.getByRole("button", { name: /当前地图 城市/ }).click();
  const current = page.getByRole("img", { name: "当前地图", exact: true });
  await expect.poll(() => current.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(120);
  await page.evaluate(async () => {
    (window as unknown as { releaseMapRead: () => void }).releaseMapRead();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(current).toBeVisible();
  await expect.poll(() => current.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(120);
});
