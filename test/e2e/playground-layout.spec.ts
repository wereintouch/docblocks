import { expect, test } from "@playwright/test";

import { RELAY } from "./helpers";

test("the sidebar opens playground views and follows browser history", async ({ page }) => {
  await page.goto("/?tables=1");
  const menu = page.getByRole("navigation", { name: "Playground views" });
  await expect(menu.getByRole("link", { name: "Tables" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("tables-section")).toBeVisible();

  await menu.getByRole("link", { name: "Design system" }).click();
  await expect(page).toHaveURL(/\/design-system$/);
  await expect(page.getByTestId("ds-btn-default")).toBeVisible();
  await expect(menu.getByRole("link", { name: "Design system" })).toHaveAttribute("aria-current", "page");

  await menu.getByRole("link", { name: "Canvas", exact: true }).click();
  await expect(page).toHaveURL(/\/canvas$/);
  await expect(page.locator('[data-slot="docblocks/editor"]')).toHaveAttribute("data-view", "canvas");

  await menu.getByRole("link", { name: "Tables" }).click();
  await expect(page).toHaveURL(/\/tables$/);
  await expect(page.getByTestId("tables-grid")).toBeVisible();
  await page.goBack();
  await expect(menu.getByRole("link", { name: "Canvas", exact: true })).toHaveAttribute("aria-current", "page");
});

test("the right panel contains document controls and live inspectors", async ({ page }) => {
  await page.goto(`/?syncUrl=${RELAY}/playground-layout`);
  const panel = page.getByRole("complementary", { name: "Document controls and diagnostics" });
  await expect(panel.getByTestId("status-a")).toHaveText("connected");
  await expect(panel.getByTestId("publish-a")).toBeVisible();
  await expect(panel.getByTestId("json-a")).toBeVisible();
  const peerHref = await panel.getByRole("link", { name: "Open client B" }).getAttribute("href");
  const peerUrl = new URL(peerHref!, page.url());
  expect(peerUrl.searchParams.get("client")).toBe("b");
  expect(peerUrl.searchParams.get("syncUrl")).toBe(`${RELAY}/playground-layout`);
  const bounds = await panel.boundingBox();
  const document = await page.getByTestId("doc-a").boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(document!.x + document!.width);

  await panel.getByTestId("share-a-everyone").click();
  await expect(panel.getByTestId("presence-share-a-label")).toHaveText("everyone");
  await panel.getByTestId("inspecttab-a-wire").click();
  await expect(panel.getByTestId("wire-a")).toBeVisible();
  await expect(panel.getByTestId("json-a")).toBeHidden();
});

test("a narrow viewport keeps navigation and both work areas within the page width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?syncUrl=${RELAY}/playground-layout-narrow`);
  await expect(page.getByRole("navigation", { name: "Playground views" })).toBeVisible();
  await expect(page.getByTestId("doc-a")).toBeVisible();
  const panel = page.getByRole("complementary", { name: "Document controls and diagnostics" });
  await expect(panel.getByTestId("status-a")).toHaveText("connected");
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflows).toBe(false);
});
