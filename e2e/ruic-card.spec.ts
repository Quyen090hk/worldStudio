import { expect, test } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("world-studio-locale", "en-US");
    sessionStorage.setItem("world-studio-opening-shown", "true");
  });
});

test("imports a RuiC card, interacts with real layers and restores it from backup", async ({ page }, testInfo) => {
  await page.goto("/manuscript");
  await expect(page.getByLabel("World name")).toBeVisible();
  await page.getByLabel("World name").fill("Card World");
  await page.getByRole("button", { name: "Enter the workspace" }).click();
  await expect(page.getByRole("button", { name: /Switch world:/ })).toBeVisible();
  await page.getByRole("button", { name: "New Entry" }).click();
  const dialog = page.getByRole("dialog", { name: "Create lore entry" });

  const images = await page.evaluate(() => {
    return ["background", "subject", "text", "effects"].map((layer) => {
      const canvas = document.createElement("canvas"); canvas.width = 280; canvas.height = 440;
      const ctx = canvas.getContext("2d")!;
      if (layer === "background") { ctx.fillStyle = "#142b46"; ctx.fillRect(0, 0, 280, 440); ctx.fillStyle = "#b2c5dc"; for (let i = 0; i < 20; i++) ctx.fillRect((i * 79) % 280, (i * 37) % 440, 2, 2); }
      if (layer === "subject") { ctx.fillStyle = "#e8ad83"; ctx.beginPath(); ctx.arc(140, 146, 40, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#599b98"; ctx.fillRect(90, 187, 100, 150); }
      if (layer === "effects") { ctx.fillStyle = "#f3dc81"; ctx.beginPath(); ctx.arc(65, 252, 15, 0, Math.PI * 2); ctx.fill(); }
      if (layer === "text") { ctx.strokeStyle = "#bfa670"; ctx.lineWidth = 4; ctx.strokeRect(8, 8, 264, 424); ctx.fillStyle = "#f4e4be"; ctx.font = "22px serif"; ctx.textAlign = "center"; ctx.fillText("STAR KEEPER", 140, 385); }
      return { name: `${layer}.png`, data: canvas.toDataURL("image/png").split(",")[1] };
    });
  });
  const config = { title: "Star keeper", subtitle: "Keeper of the night", description: "The stars remember every promise.", edition: "001", collection: "Night collection", assets: { subject: "./assets/subject.png", background: "./assets/background.png", text: "./assets/text.png", effects: "./assets/effects.png" }, parameters: { subjectScale: 1, subjectDepth: 0.6, backgroundDepth: -0.5, foil: 0.6 } };
  const configFile = { name: "card-config.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(config)) };
  const input = dialog.locator('input[accept=".json,.png"]');
  await input.setInputFiles(configFile);
  await expect(dialog.getByRole("alert")).toContainText("Missing or ambiguous image");
  await input.setInputFiles([configFile, ...images.map((img) => ({ name: img.name, mimeType: "image/png", buffer: Buffer.from(img.data, "base64") }))]);
  const preview = dialog.getByRole("region", { name: "Holographic card preview" });
  await expect(preview).toBeVisible();
  await expect(preview.locator("img")).toHaveCount(4);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(page.getByPlaceholder("Entry title")).toHaveValue("Star keeper");
  if (testInfo.project.name === "chromium") {
    const folder = testInfo.outputPath("ruic-output");
    await mkdir(join(folder, "assets"), { recursive: true });
    await mkdir(join(folder, "web"), { recursive: true });
    await writeFile(join(folder, "card-config.json"), JSON.stringify(config));
    await writeFile(join(folder, "web", "card-config.json"), JSON.stringify(config));
    await Promise.all(images.map((img) => writeFile(join(folder, "assets", img.name), Buffer.from(img.data, "base64"))));
    await dialog.locator("input[webkitdirectory]").setInputFiles(folder);
    await expect(page.getByRole("button", { name: "Create Entry", exact: true })).toBeEnabled();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Create Entry", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.goto("/entries");
  if (testInfo.project.name === "chromium") {
    const thumbnail = page.locator("article").filter({ has: page.getByText("Star keeper", { exact: true }) }).getByRole("img", { name: "Star keeper", exact: true });
    await expect(thumbnail).toBeVisible();
    await expect.poll(() => thumbnail.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await page.getByText("Star keeper", { exact: true }).first().click();
  const view = page.getByRole("region", { name: "Holographic card preview" });
  await expect(view.locator("img")).toHaveCount(4);
  await expect.poll(() => view.locator("img").evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
  const stage = view.getByRole("group", { name: /Rotate card:/ });
  const before = await stage.screenshot();
  const bounds = (await stage.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down(); await page.mouse.move(bounds.x + bounds.width / 2 + 60, bounds.y + bounds.height / 2 + 25, { steps: 8 }); await page.mouse.up();
  await expect(view.locator(".holo-card")).not.toHaveAttribute("style", "transform: rotateX(-5deg) rotateY(-9deg);");
  const after = await stage.screenshot(); expect(after.equals(before)).toBe(false);
  await view.getByRole("button", { name: "Show back" }).click();
  await expect(view.locator(".holo-card")).toHaveAttribute("data-back", "true");
  await expect(view.getByText(config.description)).toBeVisible();
  await view.getByRole("button", { name: "Original", exact: true }).click();
  await expect(view.getByLabel("Foil intensity")).toBeDisabled();
  await view.getByRole("button", { name: "Gold", exact: true }).click();
  await expect(view.getByLabel("Foil intensity")).toBeEnabled();
  await view.getByRole("button", { name: "Reset", exact: true }).click();
  await stage.focus(); await stage.press("ArrowRight"); await stage.press("f");
  await expect(view.locator(".holo-card")).toHaveAttribute("data-back", "true");
  await stage.press("r");
  await expect(view.locator(".holo-card")).toHaveAttribute("data-back", "false");
  const depth = view.getByLabel("Layer depth"); await depth.fill("2");
  await expect(view.locator(".holo-layer-subject")).toHaveAttribute("style", /translate/);
  await testInfo.attach("interactive-card", { body: await view.screenshot(), contentType: "image/png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(view.locator("img")).toHaveCount(4);

  if (testInfo.project.name !== "chromium") return;
  await page.goto("/settings");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export current world", exact: true }).click();
  const backup = await readFile((await (await downloading).path())!);
  const data = JSON.parse(backup.toString()).data;
  expect(data.entries[0].media.holographicCard.title).toBe("Star keeper");
  expect(data.assetLibrary.files).toHaveLength(4);
  await page.locator("#ws-import-current-world").setInputFiles({ name: "cards-backup.json", mimeType: "application/json", buffer: backup });
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("The workspace was restored successfully.")).toBeVisible();
  await page.goto("/entries"); await page.getByText("Star keeper", { exact: true }).first().click();
  await expect.poll(() => view.locator("img").evaluateAll((imgs) => imgs.length === 4 && imgs.every((img) => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
});
