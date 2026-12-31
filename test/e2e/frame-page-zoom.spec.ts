import { type Locator, type Page, expect, test } from "@playwright/test";

import { SETTLE, expectStays, openPane } from "./helpers";

const slot = (name: string) => `[data-slot="docblocks/${name}"]`;

async function openFrame(page: Page, room: string, { w = 240, h = 160, copies = 1 } = {}) {
  await openPane(page, "a", room);
  await page.evaluate(
    ({ w, h, copies }) => {
      const doc = window.__paneDocs!.a!;
      const surface = doc.insertBlock("surface");
      const frame = doc.insertBlock("frame", { title: "alpha" }, { parent: surface });
      doc.setGeometry(frame, { x: 0, y: 0, w, h });
      for (const edge of [-1, 1]) {
        const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
        doc.setGeometry(shape, { x: edge * (w / 2 - 60), y: edge * (h / 2 - 60), w: 100, h: 100 });
      }
      for (let i = 0; i < copies; i += 1) doc.insertBlock("frame", { frameId: frame });
    },
    { w, h, copies }
  );
  const frame = page.getByTestId("doc-a").locator(slot("frame-page")).first();
  await expect(frame).toBeVisible(SETTLE);
  return { frame, viewport: frame.locator(slot("frame-page-window")), menu: frame.locator(slot("frame-page-menu")) };
}

const renderedWidth = (shape: Locator) => shape.evaluate((el) => el.getBoundingClientRect().width);
const scrollSize = (viewport: Locator) => viewport.evaluate((el) => [el.scrollWidth, el.scrollHeight]);
const docJson = (page: Page) => page.evaluate(() => JSON.stringify(window.__paneDocs?.a?.toJSON()));

const zoomIn = (frame: Locator) => frame.getByRole("button", { name: "Zoom in", exact: true });
const zoomOut = (frame: Locator) => frame.getByRole("button", { name: "Zoom out", exact: true });
const resetZoom = (frame: Locator) => frame.getByRole("button", { name: /^Reset zoom/ });
const maximize = (frame: Locator) => frame.getByRole("button", { name: "Expand the frame to fullscreen" });

test("a large frame stays at 100% as the page narrows and scrolls to the far corner", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 850 });
  const { viewport, frame } = await openFrame(page, "frame-native-size", { w: 1600, h: 1400 });
  const shapes = viewport.locator(slot("shape"));
  await expect(shapes).toHaveCount(2);
  await expect.poll(() => renderedWidth(shapes.first())).toBe(100);

  const originalWidth = await viewport.evaluate((el) => el.clientWidth);
  await page.setViewportSize({ width: 440, height: 650 });
  await expect.poll(() => viewport.evaluate((el) => el.clientWidth)).toBeLessThan(originalWidth);
  expect(await renderedWidth(shapes.first())).toBe(100);
  expect(await scrollSize(viewport)).toEqual([1600, 1400]);
  const box = (await viewport.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual((await frame.boundingBox())!.width);
  expect(box.height).toBeLessThan(650);

  await viewport.focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await viewport.hover();
  await page.mouse.wheel(1600, 1400);
  await expect.poll(() => viewport.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(shapes.last()).toBeInViewport({ ratio: 1 });
});

test("zoom updates the frame's rendered and scroll sizes without updating the document or other frames", async ({
  page,
}) => {
  const { frame, viewport } = await openFrame(page, "frame-local-zoom", { w: 1600, h: 1400, copies: 2 });
  const shape = viewport.locator(slot("shape")).first();
  const otherShape = page.locator(slot("frame-page")).nth(1).locator(slot("shape")).first();
  const before = await docJson(page);
  await viewport.hover();
  await expect(resetZoom(frame)).toHaveText("100%");
  await zoomOut(frame).click();
  await expect(resetZoom(frame)).toHaveText("75%");
  await expect.poll(() => renderedWidth(shape)).toBe(75);
  expect(await scrollSize(viewport)).toEqual([1200, 1050]);
  expect(await renderedWidth(otherShape)).toBe(100);

  await zoomIn(frame).click();
  await zoomIn(frame).click();
  await expect(resetZoom(frame)).toHaveText("125%");
  await expect.poll(() => renderedWidth(shape)).toBe(125);
  expect(await scrollSize(viewport)).toEqual([2000, 1750]);
  await resetZoom(frame).click();
  await expect(resetZoom(frame)).toHaveText("100%");
  await expectStays(async () => expect(await docJson(page)).toBe(before));
});

test("the pointer stays in the frame hover area while crossing to fullscreen", async ({ page }) => {
  const { frame, viewport, menu } = await openFrame(page, "frame-hover-bridge");
  await viewport.hover();
  await expect(menu).toHaveCSS("opacity", "1");
  const button = (await maximize(frame).boundingBox())!;
  const windowBox = (await viewport.boundingBox())!;
  const menuBox = (await menu.boundingBox())!;
  const x = button.x + button.width / 2;
  await page.mouse.move(x, windowBox.y + 5);
  const bridgeY = (windowBox.y + menuBox.y + menuBox.height) / 2;
  await page.mouse.move(x, bridgeY);
  expect(
    await frame.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), { x, y: bridgeY })
  ).toBe(true);
  await page.mouse.move(x, button.y + button.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole("dialog", { name: "Frame: alpha" })).toBeVisible();
});

test("the keyboard reveals and operates zoom and fullscreen in edit, view, and published modes", async ({ page }) => {
  const { frame, viewport, menu } = await openFrame(page, "frame-keyboard-modes");
  await page.getByTestId("publish-a").click();
  for (const mode of ["Edit mode", "View mode", "Published"]) {
    await page.locator(slot("doc-header-mode")).getByRole("button", { name: mode, exact: true }).click();
    await page.mouse.move(1, 1);
    await viewport.focus();
    await expect(menu).toHaveCSS("opacity", "1");
    await page.keyboard.press("Tab");
    await expect(zoomOut(frame)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(resetZoom(frame)).toHaveText("75%");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(zoomOut(frame)).toBeDisabled();
    await expect(zoomOut(frame)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(resetZoom(frame)).toHaveText("25%");
    await page.keyboard.press("Tab");
    await expect(resetZoom(frame)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(resetZoom(frame)).toHaveText("100%");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(maximize(frame)).toBeFocused();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Frame: alpha" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("a large incoming batch preserves an open frame and its inline zoom", async ({ page }) => {
  const { frame, viewport } = await openFrame(page, "frame-page-growth");
  await viewport.hover();
  await zoomOut(frame).click();
  await maximize(frame).click();
  const dialog = page.getByRole("dialog", { name: "Frame: alpha" });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    doc.transact(() => {
      for (let i = 0; i < 550; i++) doc.insertBlock("paragraph");
    });
  });
  await expect(page.locator(slot("row")).nth(549)).toBeAttached();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await viewport.hover();
  await expect(resetZoom(frame)).toHaveText("75%");
});

test("touch users can zoom without hover", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true });
  try {
    const page = await context.newPage();
    const { frame, menu } = await openFrame(page, "frame-touch");
    await expect(menu).toHaveCSS("opacity", "1");
    await zoomIn(frame).tap();
    await expect(resetZoom(frame)).toHaveText("125%");
  } finally {
    await context.close();
  }
});
