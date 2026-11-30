// The canvas world's raster-grid snap: the consumer's canvas box commonly
// has an odd size (a flex column of an arbitrary height), which lands the
// world's origin on a half pixel and renders every stroke antialiased across
// two rows — the softened edges read as a scaled raster at a high zoom. The
// world's transform carries the sub-device-pixel compensation, so the origin
// (and every integer world coordinate over an integer zoom) sits on the
// grid.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasView, seedShape, toCanvas, twoPanes } from "./helpers";

/** The world's frame and its inline transform (the snap's stand). */
async function worldStand(page: Page): Promise<{ transform: string; top: number; left: number }> {
  const stand = await page.evaluate(() => {
    const world = document.querySelector<HTMLElement>('[data-slot="docblocks/canvas-world"]');
    if (world === null) throw new Error("the canvas world stands absent");
    const rect = world.getBoundingClientRect();
    return { transform: world.style.transform, top: rect.top, left: rect.left };
  });
  return { transform: stand.transform, top: stand.top, left: stand.left };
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
    // display) and the world's frame sits on whole pixels: the strokes'
    // rows align with the raster instead of straddling two.
    const stand = await worldStand(a);
    expect(stand.transform).toContain("translate(");
    expect(stand.transform).toMatch(/translate\([^)]*0\.5px\)|translate\([^)]*0\.5px, [^)]*\)/);
    expect(Math.abs(stand.top - Math.round(stand.top))).toBeLessThan(0.01);
    expect(Math.abs(stand.left - Math.round(stand.left))).toBeLessThan(0.01);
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
    expect(stand.transform).toBe("translate(0px, 0px) scale(1)");
  } finally {
    await close();
  }
});
