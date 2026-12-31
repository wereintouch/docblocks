import { expect, test } from "@playwright/test";

import { openPane } from "./helpers";

test("large article measures the load and a real scroll, keeping distant text reachable", async ({ page }) => {
  await page.addInitScript(() => {
    // Reading the native selection between individual row writes forces layout in Chromium.
    const read = window.getSelection.bind(window);
    let calls = 0;
    window.getSelection = () => {
      calls++;
      return read();
    };
    Object.defineProperty(window, "selectionReads", { get: () => calls });
  });
  await page.goto("/large-article");
  const metrics = page.getByRole("status");
  await expect(metrics).toContainText(/Ready: \d+ ms/, { timeout: 15000 });
  const rows = page.locator('[data-slot="docblocks/row"]');
  await expect(rows).toHaveCount(7180);
  expect(await page.evaluate(() => Reflect.get(window, "selectionReads"))).toBeLessThan(400);
  await page.getByRole("button", { name: "Run scroll" }).click();
  await expect(metrics).toContainText(/fps · p95/, { timeout: 10000 });
  // Broad smoke limits leave room for Strict Mode and shared CI workers.
  const report = await metrics.innerText();
  expect(Number(report.match(/Ready: (\d+)/)?.[1])).toBeLessThan(12000);
  expect(Number(report.match(/([\d.]+) fps/)?.[1])).toBeGreaterThan(10);
  await expect(rows.first()).not.toBeInViewport();
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toContainText("7180.");
  await expect(rows.last()).toBeInViewport();
});

test("long editable pages limit active drag controls without losing the last caret", async ({ page }) => {
  await page.goto("/large-article?mode=edit");
  const rows = page.locator('[data-slot="docblocks/row"]');
  await expect(rows).toHaveCount(7180, { timeout: 20000 });
  const handles = page.locator('[data-slot="docblocks/gutter"]');
  await expect(handles.first()).toBeAttached();
  expect(await handles.count()).toBeLessThan(400);
  await rows.first().locator('[data-slot="docblocks/block-content"]').click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("end-marker");
  await expect(rows.last()).toContainText("end-marker");
  await expect(rows.last().locator('[data-slot="docblocks/gutter"]')).toBeAttached();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Control+a");
  const range = await page.evaluate(() => window.getSelection()?.toString());
  expect(range).toContain("Section 1");
  expect(range).toContain("end-marker");
});

test("reordering a distant article row survives the drop and undoes in one step", async ({ page }) => {
  await page.goto("/large-article?mode=edit");
  const rows = page.locator('[data-slot="docblocks/row"]');
  const source = rows.nth(4010);
  await source.evaluate((row) => row.scrollIntoView({ block: "center" }));
  const grip = source.locator('[data-slot="docblocks/gutter"]');
  await grip.hover();
  const target = await rows.nth(4012).boundingBox();
  if (!target) throw new Error("Missing drop target");
  const start = await grip.boundingBox();
  if (!start) throw new Error("Missing drag handle");
  await page.mouse.down();
  // Allow a layout frame for each reorder instead of coalescing the entire gesture.
  const from = start.y + start.height / 2;
  const distance = target.y + target.height * 0.8 - from;
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(target.x + 30, from + (distance * step) / 12);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await page.mouse.up();
  await expect(source).toContainText("4012.");
  await source.locator('[data-slot="docblocks/block-content"]').click();
  await page.keyboard.press("Control+z");
  await expect(source).toContainText("4011.");
});

test("receiving many rows after the first edit keeps the caret and limits drag controls", async ({ page }) => {
  await openPane(page, "a", "growing-page");
  const rows = page.locator('[data-slot="docblocks/row"]');
  const first = rows.first().locator('[data-slot="docblocks/block-content"]');
  await first.click();
  await page.keyboard.type("before");
  await page.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    doc.transact(() => {
      for (let i = 0; i < 550; i++) doc.insertText(doc.insertBlock("paragraph"), 0, `Added ${i}`);
    });
  });
  await expect(rows.last()).toContainText("Added 549");
  await expect(rows.first().locator('[data-slot="docblocks/gutter"]')).toBeAttached();
  expect(await page.locator('[data-slot="docblocks/gutter"]').count()).toBeLessThan(400);
  await page.keyboard.type("-after");
  await expect(first).toContainText("before-after");
});
