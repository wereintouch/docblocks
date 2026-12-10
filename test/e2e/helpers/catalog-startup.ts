import { type Page, type Request, type Response, expect, test } from "@playwright/test";

import { loadPlayground } from "./load-playground";
import { RELAY } from "./wire";

async function openCatalogPane(page: Page, url?: string): Promise<void> {
  const room = `vreg01s-${Math.random().toString(36).slice(2, 8)}`;
  const target = url ?? `/?client=a&catalog=1&syncUrl=${RELAY}/${room}`;
  const events: string[] = [];
  let origin = "";
  const safeText = (text: string): string =>
    text.replace(/(?:https?|wss?):\/\/[^\s)\]"'<>]+/g, (value) => {
      try {
        const parsed = new URL(value);
        return parsed.origin === origin ? parsed.pathname : "[external URL]";
      } catch {
        return "[URL]";
      }
    });
  const isMainScript = (request: Request): boolean =>
    request.resourceType() === "script" && !request.serviceWorker() && request.frame() === page.mainFrame();
  const onRequest = (request: Request): void => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) origin = new URL(request.url()).origin;
  };
  const onFailed = (request: Request): void => {
    if (isMainScript(request))
      events.push(`requestfailed ${safeText(request.url())}: ${safeText(request.failure()?.errorText ?? "unknown")}`);
  };
  const onResponse = (response: Response): void => {
    if (response.status() >= 400 && isMainScript(response.request())) {
      events.push(`HTTP ${response.status()} ${safeText(response.url())}`);
    }
  };
  const onPageError = (error: Error): void => {
    events.push(`pageerror ${safeText(error.message)}`);
  };
  page.on("request", onRequest);
  page.on("requestfailed", onFailed);
  page.on("response", onResponse);
  page.on("pageerror", onPageError);
  try {
    await loadPlayground(page, target);
    await expect(page.locator("#root")).not.toBeEmpty();
    await expect(page.getByTestId("status-a")).toHaveText("connected");
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    await expect(page.locator('[data-slot="docblocks/divider"]')).toHaveCount(1);
  } catch (error) {
    try {
      await test.info().attach("catalog-startup", {
        body: events.length ? events.join("\n") : "No startup script failures or page errors captured.",
        contentType: "text/plain",
      });
    } catch {
      // Preserve the startup failure if reporting is unavailable.
    }
    throw error;
  } finally {
    page.off("request", onRequest);
    page.off("requestfailed", onFailed);
    page.off("response", onResponse);
    page.off("pageerror", onPageError);
  }
}

export { openCatalogPane };
