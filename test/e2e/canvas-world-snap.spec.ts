// The canvas world's raster-grid snap: the consumer's canvas box commonly
// has an odd size (a flex column of an arbitrary height), which lands the
// world's origin on a half pixel and renders every stroke antialiased across
// two rows — the softened edges read as a scaled raster at a high zoom. The
// world's transform carries the sub-device-pixel compensation (the zoom's
// layout stand: the local's translate's space), so the origin (and every
// integer world coordinate over an integer zoom) sits on the grid.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasView, seedShape, toCanvas, twoPanes } from "./helpers";

/** The world's frame and its inline transform + zoom (the snap's stand — the
 * screen's read stands the local's translate's zoom's multiplication back). */
async function worldStand(page: Page): Promise<{ screenTy: number; centerTop: number; centerLeft: number }> {
  const stand = await page.evaluate(() => {
    const world = document.querySelector<HTMLElement>('[data-slot="docblocks/canvas-world"]');
    if (world === null) throw new Error("the canvas world stands absent");
    const rect = world.getBoundingClientRect();
    const match = world.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
    const zoom = getComputedStyle(world).zoom;
    const z = zoom === "auto" ? 1 : parseFloat(zoom);
    return {
      screenTy: match === null ? 0 : parseFloat(match[2]!) * z,
      centerTop: rect.top + rect.height / 2,
      centerLeft: rect.left + rect.width / 2,
    };
  });
  return stand;
}

test("the world origin snaps to the device pixel over an odd container", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-world-snap");
  try {
    await toCanvas(a, "a");
    const view = canvasView(a, "a");
    await expect(view).toBeVisible(SETTLE);
    await seedShape(a, "a", { variant: "rect" }, { x: 0, y: 0, w: 200, h: 120 });
    // The consumer's own box: an odd height (the world's centre would stand
    // at 282.5 px).
    await a.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]');
      if (el !== null) el.style.height = "565px";
    });
    const toolbar = a.getByRole("toolbar", { name: "Canvas zoom" });
    for (let i = 0; i < 10; i += 1) await toolbar.getByLabel("Zoom in").click();
    await expect(toolbar.getByLabel("Reset zoom")).toHaveText("200%");

    // The compensation lands in the transform (a half CSS px at a 1x
    // display — the screen's read over the zoomed's local space) and the
    // world's origin (its centre) sits on whole pixels: the strokes'
    // rows align with the raster instead of straddling two.
    const stand = await worldStand(a);
    expect(Math.abs(stand.screenTy - 0.5)).toBeLessThan(0.01);
    expect(Math.abs(stand.centerTop - Math.round(stand.centerTop))).toBeLessThan(0.01);
    expect(Math.abs(stand.centerLeft - Math.round(stand.centerLeft))).toBeLessThan(0.01);
  } finally {
    await close();
  }
});

test("an even container at 100% stands no shift", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-world-snap-even");
  try {
    await toCanvas(a, "a");
    await expect(canvasView(a, "a")).toBeVisible(SETTLE);
    const stand = await worldStand(a);
    expect(stand.screenTy).toBe(0);
  } finally {
    await close();
  }
});
