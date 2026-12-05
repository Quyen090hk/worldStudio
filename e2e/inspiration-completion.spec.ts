import { expect, test } from "@playwright/test";

test("keeps quote selection and favorites attached to their text after deletion", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "zh-CN");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  await page.getByLabel("世界名称").fill("题记检查");
  await page.getByRole("button", { name: "进入工作区" }).click();
  await expect(page.getByRole("button", { name: /切换世界/ })).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("world-studio-custom-opening-quotes.zh-CN", JSON.stringify([
      { text: "准备删除的首句", translation: "", source: "甲" },
      { text: "正在阅读的中句", translation: "", source: "乙" },
      { text: "保留下来的末句", translation: "", source: "丙" },
    ]));
    localStorage.setItem("world-studio-selected-opening-quote.zh-CN", "9");
    localStorage.setItem("world-studio-favorite-quotes.zh-CN", "[8,9]");
    localStorage.setItem("world-studio-favorite-quotes.en-US", "[3]");
  });
  await page.goto("/inspiration");
  const quote = page.locator("blockquote");
  const favorite = page.getByRole("button", { name: "收藏", exact: true });
  await expect(quote).toHaveText("正在阅读的中句");
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "删除自定义题记" }).first().click();
  await expect(quote).toHaveText("正在阅读的中句");
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1 条收藏", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "删除自定义题记" }).first().click();
  await expect(quote).toHaveText("保留下来的末句");
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("0 条收藏", { exact: true })).toBeVisible();
  await page.reload();
  await expect(quote).toHaveText("保留下来的末句");
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("world-studio-favorite-quotes.zh-CN"))).toBe("[]");
  expect(await page.evaluate(() => localStorage.getItem("world-studio-favorite-quotes.en-US"))).toBe("[3]");
});
