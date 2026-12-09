// The shape's text edit over the frame window's inert copy: the page card
// mirrors the page's frame block (the window's inert copy of the surface's
// figures) while the canvas view stands the originals — the copy renders no
// editing surface of its own and never takes the focus from the live edit.
import { type Page, expect, test } from "@playwright/test";

import { canvasCenter, canvasView, expectStays, switchPaneView, twoPanes } from "./helpers";

/** Seed the canvas scene (a titled frame + the shape with text) and the
 * page's frame block over it (the page card's window of the same surface). */
async function seedFrameWindowScene(page: Page, client: "a" | "b"): Promise<{ shape: string }> {
  return page.evaluate((c) => {
    const docs = window.__paneDocs;
    const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    const seed = { shape: "" };
    doc.transact(() => {
      const surface = doc.insertBlock("surface");
      const frame = doc.insertBlock("frame", { title: "alpha" }, { parent: surface });
      doc.setGeometry(frame, { x: 0, y: 0, w: 400, h: 300 });
      seed.shape = doc.insertBlock("shape", { variant: "rect", text: "alpha shape" }, { parent: surface });
      doc.setGeometry(seed.shape, { x: 0, y: 0, w: 200, h: 80 });
      // The page's frame block: the inline window into the canvas frame.
      doc.insertBlock("frame", { frameId: frame }, { parent: doc.meta.id });
    });
    return seed;
  }, client);
}

test.describe("the shape's text over the frame window's copy", () => {
  test("the double-click stands one inline edit (the inert copy renders none, the focus stays)", async ({
    browser,
  }) => {
    const { a, close } = await twoPanes(browser, "canvas-shape-text-frame-copy");
    try {
      await switchPaneView(a, "a", "canvas");
      const { shape } = await seedFrameWindowScene(a, "a");
      const view = canvasView(a, "a");
      // The page card's window mirror stands the shape's copy (the inert
      // layer over the same surface): two targets stand — the live figure's
      // and the copy's.
      await expect(a.locator('[data-slot="docblocks/frame-window-content"]')).not.toHaveCount(0);
      await expect(view.locator('[data-slot="docblocks/shape-text-target"]')).toHaveCount(2);

      // The live figure stands at the canvas center (the copy is
      // pointer-transparent — the press reaches the original).
      const center = await canvasCenter(a, "a");
      await a.mouse.dblclick(center.x, center.y);
      const edit = view.locator('[data-slot="docblocks/shape-text-edit"]');
      await expect(edit).toBeVisible();
      // One editing surface stands (the copy's stand: the committed text).
      await expect(a.locator('[data-slot="docblocks/shape-text-edit"]')).toHaveCount(1);
      // The live edit keeps its focus (the copy's mount never takes it).
      expect(
        await a.evaluate(() => document.activeElement?.closest('[data-slot="docblocks/shape-text-edit"]') !== null)
      ).toBe(true);
      // The session survives the copy's mount window (no blur commit, no
      // remount): the edit stands and keeps the focus over the whole window.
      await expectStays(async () => {
        await expect(edit).toBeVisible();
        expect(
          await a.evaluate(() => document.activeElement?.closest('[data-slot="docblocks/shape-text-edit"]') !== null)
        ).toBe(true);
      });

      await a.keyboard.type("live");
      await a.keyboard.press("Escape");
      await expect(edit).toHaveCount(0);
      const text = await a.evaluate((id) => {
        const block = window.__paneDocs?.a?.getBlock(id);
        return block?.type === "shape" ? (block.attrs?.text ?? null) : null;
      }, shape);
      expect(text).toBe("alpha shapelive");
    } finally {
      await close();
    }
  });
});
