// The canvas marquee over a container: a container / frame's interior
// stands transparent (the press hit's parity) — a marquee drawn inside it
// takes the figures, never the box; the box takes the selection only when
// its border band is swept, and a container yields to its own swept
// members.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasCenter, canvasView, screenAtZoom, toCanvas, twoPanes } from "./helpers";

/** The selected ids (the data-selected wrappers). */
async function selectedIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const view = document.querySelector('[data-testid="doc-a"] [data-slot="docblocks/canvas-view"]');
    if (view === null) throw new Error("the canvas view is missing");
    return Array.from(view.querySelectorAll<HTMLElement>("[data-slot='docblocks/canvas-item'][data-selected]")).map(
      (el) => el.dataset.blockId as string
    );
  });
}

interface Seeded {
  box: string;
  left: string;
  right: string;
}

/** The container (the frame / the group) at x=700 (clear of the page
 *  miniature, 720x960 at the canvas center) with two member shapes. */
async function seedContainer(page: Page, kind: "frame" | "group"): Promise<Seeded> {
  return page.evaluate((type) => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    const json = doc.toJSON();
    const surfaceId = Object.entries(json.blocks).find(([, block]) => block.type === "surface")?.[0];
    const surface = surfaceId ?? doc.insertBlock("surface");
    const box =
      type === "group"
        ? doc.insertBlock("group", { members: [] }, { parent: surface })
        : doc.insertBlock("frame", {}, { parent: surface });
    doc.setGeometry(box, { x: 700, y: 0, w: 500, h: 320 });
    const left = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(left, { x: 600, y: -60, w: 120, h: 80 });
    const right = doc.insertBlock("shape", { variant: "ellipse" }, { parent: surface });
    doc.setGeometry(right, { x: 820, y: 60, w: 120, h: 80 });
    if (type === "group") doc.updateBlock(box, { members: [left, right] });
    return { box, left, right };
  }, kind);
}

/** The zoom-out to 50% (the frame's world box stands in the viewport's
 *  width; the page miniature shrinks clear of the marquee's start point). */
async function zoomToHalf(page: Page): Promise<void> {
  const toolbar = page.getByRole("toolbar", { name: "Canvas zoom" });
  for (let i = 0; i < 5; i += 1) await toolbar.getByLabel("Zoom out").click();
  // The settled zoom: the label rides the world's transform's render
  // commit (the same viewport state's stand — no fixed reflow wait).
  await expect(toolbar.getByLabel("Reset zoom")).toHaveText("50%");
}

/** The marquee drag between two world points at the 50% zoom. */
async function marquee(
  page: Page,
  zoom: number,
  from: { x: number; y: number },
  to: { x: number; y: number }
): Promise<void> {
  const center = await canvasCenter(page, "a");
  const start = screenAtZoom(center, from.x, from.y, zoom);
  const end = screenAtZoom(center, to.x, to.y, zoom);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

const ZOOM = 0.5;

test.describe("the canvas marquee over a container", () => {
  test("a marquee inside the frame takes the figures, not the frame", async ({ browser }) => {
    const { a, close } = await twoPanes(browser, "canvas-marquee-frame-inner");
    try {
      await toCanvas(a, "a");
      const { box, left, right } = await seedContainer(a, "frame");
      const frameWrapper = canvasView(a, "a").locator(`[data-slot="docblocks/canvas-item"][data-block-id="${box}"]`);
      await expect(frameWrapper).toHaveCount(1, SETTLE);
      await zoomToHalf(a);

      // The swept rect stands inside the frame's box (the border's band
      // stands off) and over both figures.
      await marquee(a, ZOOM, { x: 480, y: -140 }, { x: 920, y: 140 });
      expect((await selectedIds(a)).sort()).toEqual([left, right].sort());
    } finally {
      await close();
    }
  });

  test("a marquee in the frame's empty interior takes nothing", async ({ browser }) => {
    const { a, close } = await twoPanes(browser, "canvas-marquee-frame-empty");
    try {
      await toCanvas(a, "a");
      const { box } = await seedContainer(a, "frame");
      await expect(
        canvasView(a, "a").locator(`[data-slot="docblocks/canvas-item"][data-block-id="${box}"]`)
      ).toHaveCount(1, SETTLE);
      await zoomToHalf(a);

      // A corner of the interior, clear of both figures and the border band.
      await marquee(a, ZOOM, { x: 480, y: 90 }, { x: 540, y: 130 });
      expect(await selectedIds(a)).toEqual([]);
    } finally {
      await close();
    }
  });

  test("a marquee over the frame's border band takes the frame", async ({ browser }) => {
    const { a, close } = await twoPanes(browser, "canvas-marquee-frame-border");
    try {
      await toCanvas(a, "a");
      const { box } = await seedContainer(a, "frame");
      await expect(
        canvasView(a, "a").locator(`[data-slot="docblocks/canvas-item"][data-block-id="${box}"]`)
      ).toHaveCount(1, SETTLE);
      await zoomToHalf(a);

      // The left border (the box's edge at 450) — the band only, off the
      // figures' boxes.
      await marquee(a, ZOOM, { x: 430, y: -100 }, { x: 462, y: -20 });
      expect(await selectedIds(a)).toEqual([box]);
    } finally {
      await close();
    }
  });

  test("a marquee swept from the empty canvas takes the container's members, not the box", async ({ browser }) => {
    const { a, close } = await twoPanes(browser, "canvas-marquee-group");
    try {
      await toCanvas(a, "a");
      const { box, left, right } = await seedContainer(a, "group");
      await expect(
        canvasView(a, "a").locator(`[data-slot="docblocks/canvas-item"][data-block-id="${box}"]`)
      ).toHaveCount(1, SETTLE);
      await zoomToHalf(a);

      // The start stands on the empty canvas left of the container (clear
      // of the page miniature, 720x960 at the center); the sweep crosses the
      // container's left border band and both members — the box yields to
      // its members.
      await marquee(a, ZOOM, { x: 400, y: -140 }, { x: 960, y: 140 });
      expect((await selectedIds(a)).sort()).toEqual([left, right].sort());
    } finally {
      await close();
    }
  });
});
