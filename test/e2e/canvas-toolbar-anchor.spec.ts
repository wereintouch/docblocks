// The floating toolbars' placement inside the canvas's visible area: a
// shape near the canvas's top edge flips its toolbar below the box (the
// above-the-box stand would leave the canvas and land under the consumer's
// header, where no press reaches it). The flipped toolbar's own controls
// take the press — the textless shape's add-text button opens the inline
// edit.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasView, seedShape, toCanvas, twoPanes } from "./helpers";

interface Frame {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const frameOf = (page: Page, selector: string): Promise<Frame | null> =>
  page.evaluate((sel) => {
    const element = document.querySelector<HTMLElement>(sel);
    if (element === null) return null;
    const rect = element.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
  }, selector);

/** The shape's geometry near the canvas's top edge (the world y derived
 *  from the measured canvas height: the box's top ~12 px below the edge). */
function edgeGeometry(canvas: Frame): { x: number; y: number; w: number; h: number } {
  const height = canvas.bottom - canvas.top;
  return { x: 0, y: -(height / 2 - 60), w: 200, h: 90 };
}

test("the toolbar flips below a shape at the canvas's top edge and takes the press", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-toolbar-flip");
  try {
    await toCanvas(a, "a");
    const view = canvasView(a, "a");
    await expect(view).toBeVisible(SETTLE);
    const canvas = await frameOf(a, '[data-testid="doc-a"] [data-slot="docblocks/canvas-view"]');
    expect(canvas, "the canvas view stands").not.toBeNull();

    const id = await seedShape(a, "a", { variant: "rounded", fill: "#e9ecef" }, edgeGeometry(canvas!));
    const item = view.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`);
    await item.click();

    const toolbar = view.locator('[data-slot="docblocks/shape-toolbar"]');
    await expect(toolbar).toBeVisible(SETTLE);
    const itemFrame = (await item.boundingBox())!;
    const toolbarFrame = (await toolbar.boundingBox())!;
    expect(toolbarFrame.y, "the toolbar stands below the flipped box").toBeGreaterThanOrEqual(
      itemFrame.y + itemFrame.height
    );
    expect(toolbarFrame.y, "the toolbar stays inside the canvas's top edge").toBeGreaterThanOrEqual(canvas!.top);
    expect(toolbarFrame.y + toolbarFrame.height).toBeLessThanOrEqual(canvas!.bottom);

    // The flipped toolbar's own control takes the press: the textless
    // shape's add-text button opens the inline edit.
    await toolbar.locator('[data-slot="docblocks/shape-toolbar-add-text"]').click();
    await expect(view.locator('[data-slot="docblocks/shape-text-edit"]')).toBeVisible(SETTLE);
    await a.keyboard.type("top edge");
    await a.keyboard.press("Escape");
    const attrs = await a.evaluate((shapeId) => {
      const doc = window.__paneDocs?.a;
      if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
      const block = doc.getBlock(shapeId);
      return block?.type === "shape" ? (block.attrs ?? null) : null;
    }, id);
    expect(attrs).toMatchObject({ text: "top edge" });
  } finally {
    await close();
  }
});

test("the toolbar keeps the above-the-box stand over a centered shape", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-toolbar-above");
  try {
    await toCanvas(a, "a");
    const view = canvasView(a, "a");
    await expect(view).toBeVisible(SETTLE);
    const id = await seedShape(a, "a", { variant: "rounded" }, { x: 0, y: 0, w: 200, h: 90 });
    const item = view.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`);
    await item.click();

    const toolbar = view.locator('[data-slot="docblocks/shape-toolbar"]');
    await expect(toolbar).toBeVisible(SETTLE);
    const itemFrame = (await item.boundingBox())!;
    const toolbarFrame = (await toolbar.boundingBox())!;
    expect(toolbarFrame.y + toolbarFrame.height, "the toolbar stands above the box").toBeLessThanOrEqual(itemFrame.y);
  } finally {
    await close();
  }
});
