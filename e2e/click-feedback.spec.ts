import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function openInspiration(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
  await page.goto("/manuscript");
  await expect(page.getByLabel("World name")).toBeVisible();
  await page.getByLabel("World name").fill("Interaction World");
  await page.getByRole("button", { name: "Enter the workspace" }).click();
  await expect(page.getByRole("button", { name: /Switch world:/ })).toBeVisible();
  await page.goto("/inspiration");
  await expect(page.getByRole("button", { name: "Favorite", exact: true })).toBeVisible();
}

test("favorite feedback follows native clicks, cleans up and supports keyboard activation", async ({ page }, testInfo) => {
  await openInspiration(page);
  const favorite = page.getByRole("button", { name: "Favorite", exact: true });
  await favorite.scrollIntoViewIfNeeded();
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  // Freeze the actual animation after its first frame so screenshots show the burst.
  await page.evaluate(() => {
    document.addEventListener("click", () => requestAnimationFrame(() => {
      for (const animation of document.getAnimations()) {
        const node = (animation.effect as KeyframeEffect | null)?.target;
        if (node instanceof Element && (node.closest(".ws-click-feedback-layer") || node.matches('[data-click-feedback="reaction"], [data-feedback-icon]'))) {
          animation.pause(); animation.currentTime = 130;
        }
      }
    }), { once: true, capture: true });
  });
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".ws-feedback-burst")).toHaveCount(1);
  expect(await page.locator(".ws-click-feedback-layer").evaluate((node) => getComputedStyle(node).pointerEvents)).toBe("none");
  await expect.poll(() => favorite.evaluate((node) => node.getAnimations().some((animation) => animation.playState === "paused"))).toBe(true);
  await testInfo.attach("favorite-click-feedback", { body: await page.screenshot({ path: testInfo.outputPath("favorite-feedback.png") }), contentType: "image/png" });
  await page.evaluate(() => document.getAnimations().forEach((animation) => { if (animation.playState === "paused") animation.play(); }));
  await expect(page.locator(".ws-click-feedback-layer > *")).toHaveCount(0);
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".ws-feedback-burst")).toHaveCount(0);
  await favorite.focus(); await favorite.press("Enter");
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".ws-click-feedback-layer > *")).toHaveCount(0);
  await page.reload();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("reduced motion keeps state feedback without animations or pressing scale", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openInspiration(page);
  const favorite = page.getByRole("button", { name: "Favorite", exact: true });
  await favorite.scrollIntoViewIfNeeded();
  const bounds = (await favorite.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2); await page.mouse.down();
  expect(await favorite.evaluate((node) => getComputedStyle(node).scale)).toBe("1");
  await page.mouse.up();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".ws-click-feedback-layer > *")).toHaveCount(0);
  await expect(favorite.locator("svg")).toHaveAttribute("fill", "currentColor");
  expect(await favorite.evaluate((node) => node.getAnimations().length)).toBe(0);
});

test("click decoration does not intercept touch, navigation or disabled controls", async ({ page }, testInfo) => {
  await openInspiration(page);
  const custom = page.getByRole("button", { name: "Add your own line", exact: true });
  if (testInfo.project.name === "mobile-chromium") await custom.tap(); else await custom.click();
  const save = page.getByRole("button", { name: "Keep this line", exact: true });
  await expect(save).toBeDisabled();
  await save.dispatchEvent("click");
  await expect(save).toBeDisabled();
  await expect(page.locator(".ws-click-feedback-layer > *")).toHaveCount(0);
  await page.getByRole("button", { name: "New Entry", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Create lore entry" })).toBeVisible();
  await page.getByPlaceholder("Entry title").fill("Feedback entry");
  await page.getByRole("button", { name: "Create Entry", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Create lore entry" })).toBeHidden();
  await page.goto("/entries");
  await page.getByText("Feedback entry", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Feedback entry" })).toBeVisible();
  await expect(page.locator(".ws-click-feedback-layer > *")).toHaveCount(0);
});
