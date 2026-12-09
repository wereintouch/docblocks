import { expect, test } from "@playwright/test";

import { SETTLE, blockShapes, canvasView, seedShape, toCanvas, twoPanes } from "./helpers";

test.setTimeout(45_000);

test("moving at fractional zoom snaps to the world grid and undoes in one step", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-grid-gesture");
  try {
    await toCanvas(a, "a");
    const initial = { x: 0, y: 0, w: 120, h: 80 };
    const id = await seedShape(a, "a", { variant: "rect" }, initial);
    const view = canvasView(a, "a");
    const toolbar = view.getByRole("toolbar", { name: "Canvas zoom" });
    for (let i = 0; i < 5; i += 1) await toolbar.getByLabel("Zoom out").click();
    await expect(toolbar.getByLabel("Reset zoom")).toHaveText("50%");

    const item = view.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`);
    const box = await item.boundingBox();
    if (box === null) throw new Error("The canvas item is not visible");
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await a.mouse.move(start.x, start.y);
    await a.mouse.down();
    await a.mouse.move(start.x + 17, start.y - 13, { steps: 8 });
    await a.mouse.up();

    await expect
      .poll(async () => (await blockShapes(a, "a"))[id]?.geometry, SETTLE)
      .toEqual({
        x: 30,
        y: -30,
        w: 120,
        h: 80,
      });
    await a.keyboard.press("Control+z");
    await expect.poll(async () => (await blockShapes(a, "a"))[id]?.geometry, SETTLE).toEqual(initial);
  } finally {
    await close();
  }
});
