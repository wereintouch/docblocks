// The connector's bend points: the toolbar's action adds a waypoint at the
// route's middle segment, the dot drags the route's corner (one updateBlock
// on the release), the dot's double-click removes the point, and the
// route's data stands over the wire (the other pane) and the undo.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasCenter, canvasView, toCanvas, twoPanes } from "./helpers";

test.setTimeout(45_000);

interface Seeded {
  left: string;
  right: string;
  connector: string;
}

/** The two shapes (the horizontal stand) + the line between their sides. */
async function seedLine(page: Page): Promise<Seeded> {
  return page.evaluate(() => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    const json = doc.toJSON();
    const surfaceId = Object.entries(json.blocks).find(([, block]) => block.type === "surface")?.[0];
    const surface = surfaceId ?? doc.insertBlock("surface");
    const left = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(left, { x: -300, y: -100, w: 200, h: 100 });
    const right = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(right, { x: 300, y: 100, w: 200, h: 100 });
    const connector = doc.insertBlock(
      "connector",
      { start: { blockId: left, port: "east" }, end: { blockId: right, port: "west" } },
      { parent: surface }
    );
    return { left, right, connector };
  });
}

/** The connector's stored waypoints (the surface-local px). */
async function pointsOf(page: Page, client: "a" | "b" = "a"): Promise<[number, number][]> {
  return page.evaluate(
    ({ client }) => {
      const docs = window.__paneDocs;
      const doc = (client === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) return [];
      const json = doc.toJSON();
      const block = Object.values(json.blocks).find((entry) => entry.type === "connector");
      return (block?.attrs?.points as [number, number][] | undefined) ?? [];
    },
    { client }
  );
}

const dots = (page: Page) => canvasView(page, "a").locator('[data-slot="docblocks/connector-waypoints"] svg');

test("the bend point: added, dragged, removed — persisted over the wire and the undo", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "canvas-connector-waypoints");
  try {
    await toCanvas(a, "a");
    await toCanvas(b, "b");
    await seedLine(a);
    await expect.poll(async () => (await pointsOf(b, "b")).length, SETTLE).toBe(0);

    // The line's selection: the press over its middle (the geometry's hit,
    // the page miniature under it stands no press).
    const center = await canvasCenter(a, "a");
    await a.mouse.click(center.x, center.y);
    const toolbar = canvasView(a, "a").locator('[data-slot="docblocks/connector-toolbar"]');
    await expect(toolbar).toBeVisible(SETTLE);

    // The add's stand: the route's middle segment's middle (the line runs
    // from the left box's east edge (-200, -100) to the right's west edge
    // (200, 100) — the middle stands at the canvas's center).
    await toolbar.locator('[data-slot="docblocks/connector-toolbar-bend"]').click();
    await expect.poll(() => pointsOf(a), SETTLE).toEqual([[0, 0]]);
    await expect(dots(a)).toHaveCount(1, SETTLE);

    // The dot's drag: the press on the dot, the move, the release — one
    // updateBlock (the route's corner follows).
    const dotBox = (await dots(a).first().boundingBox())!;
    await a.mouse.move(dotBox.x + dotBox.width / 2, dotBox.y + dotBox.height / 2);
    await a.mouse.down();
    await a.mouse.move(dotBox.x + dotBox.width / 2 - 60, dotBox.y + dotBox.height / 2 - 40, { steps: 8 });
    await a.mouse.up();
    await expect.poll(async () => (await pointsOf(a))[0]?.[1] ?? 0, SETTLE).toBeLessThan(-20);
    const dragged = (await pointsOf(a))[0]!;
    // The wire: the other pane's doc stands the same route.
    await expect.poll(() => pointsOf(b, "b"), SETTLE).toEqual([dragged]);

    // The dot's double-click removes the point (the route re-derives from
    // the endpoints only — the attr drops).
    const afterDragBox = (await dots(a).first().boundingBox())!;
    await a.mouse.dblclick(afterDragBox.x + afterDragBox.width / 2, afterDragBox.y + afterDragBox.height / 2);
    await expect.poll(() => pointsOf(a), SETTLE).toEqual([]);
    await expect(dots(a)).toHaveCount(0, SETTLE);
    await expect.poll(() => pointsOf(b, "b"), SETTLE).toEqual([]);

    // The undo restores the removed route (one step per write).
    await a.evaluate(() => {
      const doc = window.__paneDocs?.a;
      if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
      doc.undo();
    });
    await expect.poll(() => pointsOf(a), SETTLE).toEqual([dragged]);
  } finally {
    await close();
  }
});
