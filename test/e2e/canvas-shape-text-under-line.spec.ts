// The shape's text over the connector's line (the line paints over the
// shape — the shape is inserted first, the connector last): the dblclick
// over the shape's box enters the SHAPE's text edit (the line's hit path is
// DOM-top over the shape — the single element's hit test never reaches the
// shape's target), and the line's label edit stands over the line's own
// reach (the point clear of the shape's box).
import { type Page, expect, test } from "@playwright/test";

import { canvasCenter, canvasView, screenAt, toCanvas, twoPanes } from "./helpers";

/** Seed: the center shape (inserted first — the connector's line paints
 * over it, the line runs through the canvas center = the shape's center) +
 * the two side shapes (far enough for the line's own reach to stand clear of
 * the endpoint's handles and the shape's box) + the connector. */
async function seedShapeUnderLine(page: Page, client: "a" | "b"): Promise<string> {
  return page.evaluate((c) => {
    const docs = window.__paneDocs;
    const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    const seed = { shapeId: "" };
    doc.transact(() => {
      const json = doc.toJSON();
      const surfaceId =
        Object.entries(json.blocks).find(([, block]) => block.type === "surface")?.[0] ?? doc.insertBlock("surface");
      seed.shapeId = doc.insertBlock("shape", { variant: "rect", text: "under the line" }, { parent: surfaceId });
      doc.setGeometry(seed.shapeId, { x: 0, y: 0, w: 80, h: 60 });
      const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surfaceId });
      doc.setGeometry(a, { x: -200, y: 0, w: 100, h: 60 });
      const b = doc.insertBlock("shape", { variant: "rect" }, { parent: surfaceId });
      doc.setGeometry(b, { x: 200, y: 0, w: 100, h: 60 });
      doc.insertBlock("connector", { start: { blockId: a }, end: { blockId: b } }, { parent: surfaceId });
    });
    return seed.shapeId;
  }, client);
}

/** The pane doc's connector's label (undefined when absent). */
async function labelOf(page: Page, client: "a" | "b"): Promise<unknown> {
  return page.evaluate((c) => {
    const docs = window.__paneDocs;
    const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
    if (doc === null) return null;
    const blocks = doc.toJSON().blocks;
    const conn = Object.values(blocks).find((block) => block.type === "connector") as
      { attrs?: Record<string, unknown> } | undefined;
    return conn?.attrs?.label ?? null;
  }, client);
}

test.describe("the shape's text over the connector's line", () => {
  test("the dblclick over the shape's box enters the shape's text edit (the label's entry stands off)", async ({
    browser,
  }) => {
    const { a, close } = await twoPanes(browser, "canvas-shape-text-under-line");
    try {
      await toCanvas(a, "a");
      const shapeId = await seedShapeUnderLine(a, "a");
      const view = canvasView(a, "a");
      await expect(
        view.locator(
          `[data-slot="docblocks/canvas-item"][data-block-id="${shapeId}"] [data-slot="docblocks/shape-text-target"]`
        )
      ).toBeVisible();

      // The line's midpoint = the canvas center = the shape's center (the
      // line runs through the shape; the line stands last — it paints over
      // it). The dblclick over the shape's box under the line enters the
      // shape's text edit, never the line's label.
      const center = await canvasCenter(a, "a");
      await a.mouse.dblclick(center.x, center.y);
      const edit = view.locator('[data-slot="docblocks/shape-text-edit"]');
      await expect(edit).toBeVisible();
      expect(await view.locator('[data-slot="docblocks/connector-label-edit"]').count()).toBe(0);

      // The commit (the Escape): the text stands on the SHAPE (the line's
      // label stands nothing).
      await a.keyboard.press("Escape");
      await expect(edit).toHaveCount(0);
      const text = await a.evaluate((id) => {
        const docs = window.__paneDocs;
        const doc = docs?.a ?? null;
        if (doc === null) return null;
        const block = doc.getBlock(id);
        return block?.type === "shape" ? (block.attrs?.text ?? null) : null;
      }, shapeId);
      expect(text).toBe("under the line");
      expect(await labelOf(a, "a")).toBeNull();
    } finally {
      await close();
    }
  });

  test("the line's label entry stands over the line's own reach (the point clear of the shape's box)", async ({
    browser,
  }) => {
    const { a, close } = await twoPanes(browser, "canvas-shape-text-label-reach");
    try {
      await toCanvas(a, "a");
      await seedShapeUnderLine(a, "a");

      // The gap between the center shape's left edge (-40) and the side
      // shape's right edge (-150): the line's band only (no shape's box
      // under the point, the endpoint's handles' clear of the reach — the
      // press's selection's stand). The label's entry stands.
      const center = await canvasCenter(a, "a");
      const point = screenAt(center, -100, 0);
      await a.mouse.dblclick(point.x, point.y);
      const input = a.locator('[data-slot="docblocks/connector-label-edit"]');
      await expect(input).toBeVisible();

      // The typed commit stands the connector's label (never the shape's
      // text).
      await input.fill("over the shape");
      await input.press("Enter");
      await expect.poll(() => labelOf(a, "a")).toBe("over the shape");
    } finally {
      await close();
    }
  });
});
