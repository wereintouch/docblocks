import { type Page, expect, test } from "@playwright/test";

import { loadPlayground } from "./helpers/load-playground";

const START = "/startup-fixture";
const MODULE = "/startup-module.js";
const NETWORK_CHANGE = "net::ERR_NETWORK_CHANGED";

async function interruptModule(page: Page, errors: string[], mounted = false) {
  let navigations = 0;
  await page.route(`**${START}`, (route) => {
    navigations++;
    return route.fulfill({
      contentType: "text/html",
      body: `<div id="root"></div>${mounted ? '<script>document.querySelector("#root").textContent = "ready"</script>' : ""}<script type="module" src="${MODULE}"></script>`,
    });
  });
  await page.route(`**${MODULE}`, (route) => {
    if (navigations <= errors.length) return route.abort();
    return route.fulfill({
      contentType: "text/javascript",
      body: 'document.querySelector("#root").textContent = "ready"',
    });
  });
  // Playwright can abort a real module fetch but cannot select Chromium's network-change error code.
  page.on("requestfailed", (request) => {
    if (new URL(request.url()).pathname === MODULE) {
      Object.defineProperty(request, "failure", { value: () => ({ errorText: errors[navigations - 1] }) });
    }
  });
  return () => navigations;
}

test("an interrupted startup module gets one fresh navigation", async ({ page }) => {
  const count = await interruptModule(page, [NETWORK_CHANGE]);
  await loadPlayground(page, START);
  await expect(page.locator("#root")).toHaveText("ready");
  expect(count()).toBe(2);
});

test("a second network change fails startup", async ({ page }) => {
  const count = await interruptModule(page, [NETWORK_CHANGE, NETWORK_CHANGE]);
  await expect(loadPlayground(page, START)).rejects.toThrow("Network changed again");
  expect(count()).toBe(2);
});

test("other module errors leave the original page available for diagnosis", async ({ page }) => {
  const count = await interruptModule(page, ["net::ERR_FAILED"]);
  await loadPlayground(page, START);
  await expect(page.locator("#root")).toBeEmpty();
  expect(count()).toBe(1);
});

test("a network change does not reload a mounted page", async ({ page }) => {
  const count = await interruptModule(page, [NETWORK_CHANGE], true);
  await loadPlayground(page, START);
  await expect(page.locator("#root")).toHaveText("ready");
  expect(count()).toBe(1);
});
