import { renderToReadableStream, renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it } from "vitest";

import { AppRoutes } from "./routes";
import { I18nProvider, preloadLocale } from "../shared/i18n";
import { ThemeProvider } from "../shared/theme/ThemeProvider";
import { SoftDialogProvider } from "../shared/components/SoftDialogProvider";
import { useWorldRegistryStore } from "../features/world/stores/useWorldRegistryStore";
import { NotFoundPage } from "../shared/components/NotFoundPage";

async function render(path: string) {
  const stream = await renderToReadableStream(
    <ThemeProvider><I18nProvider><SoftDialogProvider><MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter></SoftDialogProvider></I18nProvider></ThemeProvider>,
  );
  await stream.allReady;
  return new Response(stream).text();
}

describe("AppRoutes", () => {
  beforeAll(async () => {
    await preloadLocale("en-US");
  });

  it("shows world setup instead of inventing a default world", async () => {
    useWorldRegistryStore.setState({ worlds: [], activeWorldId: "" });
    expect(await render("/manuscript")).toContain("Create your first world");
  });

  it("keeps the setup screen visible until a new world is active", async () => {
    useWorldRegistryStore.setState({
      worlds: [
        {
          id: "pending-world",
          name: "Pending World",
          description: "",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      activeWorldId: "",
    });

    expect(await render("/manuscript")).toContain("Create your first world");
  });

  it("renders a recoverable not-found destination", () => {
    const html = renderToString(<I18nProvider><MemoryRouter><NotFoundPage /></MemoryRouter></I18nProvider>);
    expect(html).toContain("Page not found");
    expect(html).toContain('href="/manuscript"');
  });
});
