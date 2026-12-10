import { type Locator, type Page, expect, test } from "@playwright/test";

import { canvasView, expectStays, outCount, toCanvas, twoPanes } from "./helpers";

type Point = { x: number; y: number };

async function centerOf(locator: Locator): Promise<Point> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, point: Point, world: Locator) {
  const previous = await world.evaluate((el) => getComputedStyle(el).transform);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 30, point.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => world.evaluate((el) => getComputedStyle(el).transform)).not.toBe(previous);
}

for (const mode of ["hand", "space"] as const) {
  test(`${mode} pans over object content and connector controls without writes`, async ({ browser }) => {
    const { a, close } = await twoPanes(browser, `canvas-pan-objects-${mode}`);
    try {
      await toCanvas(a, "a");
      const ids = await a.evaluate(() => {
        const doc = window.__paneDocs!.a!;
        const surface =
          Object.entries(doc.toJSON().blocks).find(([, block]) => block.type === "surface")?.[0] ??
          doc.insertBlock("surface");
        const group = doc.insertBlock("group", { title: "Pan title", members: [] }, { parent: surface });
        doc.setGeometry(group, { x: -180, y: -100, w: 200, h: 120 });
        const shape = doc.insertBlock("shape", { variant: "rect", text: "Pan text" }, { parent: surface });
        doc.setGeometry(shape, { x: 140, y: -100, w: 160, h: 100 });
        const text = doc.insertBlock("canvas-text", undefined, { parent: surface });
        doc.setGeometry(text, { x: -180, y: 60, w: 140, h: 40 });
        doc.insertText(text, 0, "Canvas text");
        const connector = doc.insertBlock(
          "connector",
          { start: { x: -120, y: 120 }, end: { x: 120, y: 120 }, points: [[0, 120]] },
          { parent: surface }
        );
        return { group, shape, text, connector };
      });
      const view = canvasView(a, "a");
      const world = view.locator('[data-slot="docblocks/canvas-world"]');
      const line = await centerOf(view.locator(`[data-connector-id="${ids.connector}"]`));
      await a.mouse.click(line.x + 40, line.y);
      const waypoint = view.locator(`[data-connector-waypoint-id="${ids.connector}"]`);
      await expect(waypoint).toBeVisible();
      const waypointPoint = await centerOf(waypoint);
      const before = await a.evaluate(() => window.__paneDocs!.a!.toJSON());
      const outgoing = await outCount(a, "a");
      if (mode === "hand") await view.getByLabel("Switch to the pan mode").click();
      else {
        await view.focus();
        await a.keyboard.down("Space");
      }
      await expect(waypoint).toHaveCount(0);
      await a.mouse.dblclick(waypointPoint.x, waypointPoint.y);
      await a.mouse.dblclick(line.x + 40, line.y);
      const content = view.locator(
        `[data-slot="docblocks/canvas-item"][data-block-id="${ids.text}"] [data-slot="docblocks/block-content"]`
      );
      const textPoint = await centerOf(content);
      await a.mouse.dblclick(textPoint.x, textPoint.y);
      const selected = view.locator('[data-slot="docblocks/canvas-item"][data-selected="true"]');
      await expectStays(async () => {
        expect(await selected.count()).toBe(1);
        expect(await selected.getAttribute("data-block-id")).toBe(ids.connector);
        expect(await view.locator('[data-slot="docblocks/connector-label-edit"]').count()).toBe(0);
        expect(await content.evaluate((el) => el instanceof HTMLElement && el.isContentEditable)).toBe(false);
      });
      await drag(a, waypointPoint, world);
      await drag(a, await centerOf(content), world);
      await expect(selected).toHaveCount(1);
      await expect(selected).toHaveAttribute("data-block-id", ids.connector);
      const title = await centerOf(
        view.locator(
          `[data-slot="docblocks/canvas-title-chip"][data-block-id="${ids.group}"] [data-slot="docblocks/group-title"]`
        )
      );
      await a.mouse.dblclick(title.x, title.y);
      await drag(a, title, world);
      const shapeText = await centerOf(
        view.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${ids.shape}"]`).getByText("Pan text")
      );
      await a.mouse.dblclick(shapeText.x, shapeText.y);
      await drag(a, shapeText, world);
      await expectStays(async () => {
        expect(await a.evaluate(() => window.__paneDocs!.a!.toJSON())).toEqual(before);
        expect(await outCount(a, "a")).toBe(outgoing);
        expect(await selected.count()).toBe(1);
        expect(await selected.getAttribute("data-block-id")).toBe(ids.connector);
        expect(
          await view
            .locator('[data-slot="docblocks/group-title-edit"], [data-slot="docblocks/shape-text-edit"]')
            .count()
        ).toBe(0);
      });
      if (mode === "space") await a.keyboard.up("Space");
    } finally {
      await close();
    }
  });
}
