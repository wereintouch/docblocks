import { type Page, expect, test } from "@playwright/test";

import { docBlocks, seedScene } from "./canvas-container-scene";
import { connectorOf, fullEndpointAttrs, lineD } from "./connector-draw-helpers";
import { SETTLE, canvasCenter, canvasView, toCanvas, twoPanes } from "./helpers";

test.setTimeout(45_000);

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
}

async function seedConnector(page: Page, group: string): Promise<string> {
  return page.evaluate((groupId) => {
    const doc = window.__paneDocs?.a;
    if (!doc) throw new Error("Document is not mounted");
    const surface = Object.entries(doc.toJSON().blocks).find(([, block]) => block.type === "surface")?.[0];
    if (!surface) throw new Error("Surface is missing");
    return doc.insertBlock(
      "connector",
      { start: { x: -180, y: -120 }, end: { blockId: groupId, port: "west", portT: 0.25 }, variant: "straight" },
      { parent: surface }
    );
  }, group);
}

for (const direction of ["from", "to"] as const) {
  test(`drawing ${direction} an off-midpoint group edge stores its anchor`, async ({ browser }) => {
    const { a, b, close } = await twoPanes(browser, `group-draw-${direction}`);
    try {
      await toCanvas(a, "a");
      await toCanvas(b, "b");
      const { group, outside } = await seedScene(a, "a");
      await expect.poll(async () => (await docBlocks(b, "b"))[group], SETTLE).toBeDefined();
      const center = await canvasCenter(a, "a");
      const groupEdge = { x: center.x + 240, y: center.y - 40 };
      const shapeEdge = { x: center.x - 200, y: center.y };
      const dock = canvasView(a, "a").getByRole("toolbar", { name: "Canvas tools" });
      await dock.getByLabel("Connector").click();
      await drag(a, direction === "from" ? groupEdge : shapeEdge, direction === "from" ? shapeEdge : groupEdge);
      const connector = await connectorOf(a, "a");
      expect(connector).not.toBeNull();
      const groupRef = { blockId: group, port: "east", portT: 0.25 };
      const shapeRef = { blockId: outside, port: "west", portT: 0.5 };
      await expect
        .poll(async () => fullEndpointAttrs(b, "b", connector!), SETTLE)
        .toEqual({
          start: direction === "from" ? groupRef : shapeRef,
          end: direction === "from" ? shapeRef : groupRef,
        });
    } finally {
      await close();
    }
  });
}

test("drawing from a shared edge binds to the figure away from its midpoint", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "group-shared-start");
  try {
    await toCanvas(a, "a");
    const { outside } = await seedScene(a, "a");
    const shape = await a.evaluate(() => {
      const doc = window.__paneDocs!.a!;
      const surface = Object.entries(doc.toJSON().blocks).find(([, block]) => block.type === "surface")![0];
      const id = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
      doc.setGeometry(id, { x: 200, y: -20, w: 80, h: 100 });
      return id;
    });
    const center = await canvasCenter(a, "a");
    await canvasView(a, "a").getByRole("toolbar", { name: "Canvas tools" }).getByLabel("Connector").click();
    await a.mouse.click(center.x + 240, center.y - 50);
    await a.mouse.click(center.x - 200, center.y);
    const connector = await connectorOf(a, "a");
    expect(await fullEndpointAttrs(a, "a", connector!)).toEqual({
      start: { blockId: shape, port: "east", portT: 0.2 },
      end: { blockId: outside, port: "west", portT: 0.5 },
    });
  } finally {
    await close();
  }
});

for (const offset of [0, 4]) {
  test(`reconnecting prefers a shape ${offset}px from the group edge`, async ({ browser }) => {
    const { a, close } = await twoPanes(browser, `group-reconnect-priority-${offset}`);
    try {
      await toCanvas(a, "a");
      const { group } = await seedScene(a, "a");
      const shape = await a.evaluate((offsetX) => {
        const doc = window.__paneDocs?.a;
        if (!doc) throw new Error("Document is not mounted");
        const surface = Object.entries(doc.toJSON().blocks).find(([, block]) => block.type === "surface")?.[0];
        if (!surface) throw new Error("Surface is missing");
        const id = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
        doc.setGeometry(id, { x: 200 + offsetX, y: -40, w: 80, h: 40 });
        return id;
      }, offset);
      const connector = await seedConnector(a, group);
      const center = await canvasCenter(a, "a");
      await a.mouse.click(center.x - 90, center.y - 80);
      const handle = a.locator(
        `[data-connector-endpoint="end"][data-connector-endpoint-id="${connector}"] circle:nth-child(2)`
      );
      const box = await handle.boundingBox();
      expect(box).not.toBeNull();
      await drag(
        a,
        { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
        { x: center.x + 240 + offset, y: center.y - 40 }
      );
      await expect
        .poll(async () => fullEndpointAttrs(a, "a", connector), SETTLE)
        .toEqual(
          expect.objectContaining({
            end: { blockId: shape, port: "east", portT: 0.5 },
          })
        );
    } finally {
      await close();
    }
  });
}

test("reconnecting to an off-midpoint group edge stores its anchor", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "group-reconnect-edge");
  try {
    await toCanvas(a, "a");
    await toCanvas(b, "b");
    const { group } = await seedScene(a, "a");
    const connector = await seedConnector(a, group);
    const center = await canvasCenter(a, "a");
    await a.mouse.click(center.x - 90, center.y - 80);
    const handle = a.locator(
      `[data-connector-endpoint="end"][data-connector-endpoint-id="${connector}"] circle:nth-child(2)`
    );
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    await drag(a, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }, { x: center.x + 240, y: center.y - 40 });
    await expect
      .poll(async () => fullEndpointAttrs(b, "b", connector), SETTLE)
      .toEqual(
        expect.objectContaining({
          end: { blockId: group, port: "east", portT: 0.25 },
        })
      );
  } finally {
    await close();
  }
});

test("moving and resizing a group reroutes its bound connector on the peer", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "group-docking-follow");
  try {
    await toCanvas(a, "a");
    await toCanvas(b, "b");
    const { group } = await seedScene(a, "a");
    const connector = await seedConnector(a, group);
    await expect.poll(async () => lineD(b, "b", connector), SETTLE).not.toBeNull();
    const before = await lineD(b, "b", connector);
    const center = await canvasCenter(a, "a");
    await drag(a, { x: center.x + 120, y: center.y - 80 }, { x: center.x + 160, y: center.y - 60 });
    await expect
      .poll(async () => (await docBlocks(b, "b"))[group]?.geometry, SETTLE)
      .toEqual({ x: 160, y: 20, w: 240, h: 160 });
    await expect.poll(async () => lineD(b, "b", connector), SETTLE).not.toBe(before);
    const moved = await lineD(b, "b", connector);
    const handle = canvasView(a, "a").locator('[data-slot="docblocks/canvas-handles"] [data-handle="e"]');
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    await drag(
      a,
      { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
      { x: box!.x + box!.width / 2 + 40, y: box!.y + box!.height / 2 }
    );
    await expect
      .poll(async () => (await docBlocks(b, "b"))[group]?.geometry, SETTLE)
      .toEqual({ x: 180, y: 20, w: 280, h: 160 });
    // Resize the west edge instead: the bound west port must change position.
    const west = canvasView(a, "a").locator('[data-slot="docblocks/canvas-handles"] [data-handle="w"]');
    const westBox = await west.boundingBox();
    expect(westBox).not.toBeNull();
    await drag(
      a,
      { x: westBox!.x + westBox!.width / 2, y: westBox!.y + westBox!.height / 2 },
      { x: westBox!.x + westBox!.width / 2 - 40, y: westBox!.y + westBox!.height / 2 }
    );
    await expect.poll(async () => lineD(b, "b", connector), SETTLE).not.toBe(moved);
    expect(await fullEndpointAttrs(b, "b", connector)).toEqual(
      expect.objectContaining({ end: { blockId: group, port: "west", portT: 0.25 } })
    );
    expect(await lineD(b, "b", connector)).toBe(await lineD(a, "a", connector));
  } finally {
    await close();
  }
});
