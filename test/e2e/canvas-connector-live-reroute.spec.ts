// The orthogonal connector's live's re-route over the stored sectors (the
// seeded's scene's repro's stand): the two shapes + the blocker + the stored
// sectors over the WRONG order (the deterministic's selection's stand over
// the data's order's irrelevance) — the vertical run stands draggable (the
// parallel's shift's commit), the figure's drag stands the line's live's
// follow over the frame's (the obstacle's avoidance stands the preview's
// box — the crossing's absence), and the release's route stands stable.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasCenter, toCanvas, twoPanes } from "./helpers";

test.setTimeout(45_000);

/** The seeded's scene (the data's sectors over the [v, h]'s order — the
 *  deterministic's selection's stand over the data's order's irrelevance).
 *  Returns the connector's id (the pane stands the seeded scene's own
 *  connector too — the read's over the id's stand). */
async function seedOwnerScene(page: Page): Promise<string> {
  return page.evaluate(() => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    const json = doc.toJSON();
    const surfaceId = Object.entries(json.blocks).find(([, block]) => block.type === "surface")?.[0];
    const surface = surfaceId ?? doc.insertBlock("surface");
    const left = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(left, { x: -250, y: -60, w: 120, h: 240 });
    const right = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(right, { x: 90, y: -80, w: 140, h: 180 });
    const blocker = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(blocker, { x: 5, y: 25, w: 90, h: 50 });
    // The seeded scene's own shapes stand moved far away (the obstacle's
    // list's purity's stand over the seeded's scene's repro's stand).
    const own = [left, right, blocker];
    for (const [blockId, block] of Object.entries(json.blocks)) {
      if (block.type === "shape" && !own.includes(blockId)) {
        doc.setGeometry(blockId, { x: 3000, y: 3000, w: 10, h: 10 });
      }
    }
    return doc.insertBlock(
      "connector",
      {
        start: { blockId: left, port: "east" },
        end: { blockId: right, port: "west" },
        variant: "orthogonal",
        sectors: [
          { axis: "v", offset: -10, from: [-10, -200], to: [-10, -10] },
          { axis: "h", offset: -200, from: [-130, -200], to: [-10, -200] },
        ],
      } as never,
      { parent: surface }
    );
  });
}

async function dOf(page: Page, id: string): Promise<string> {
  return page.evaluate(
    (connectorId) =>
      document.querySelector<SVGPathElement>(`path[data-connector-id="${connectorId}"]`)?.getAttribute("d") ?? "",
    id
  );
}

async function sectorsOf(page: Page, id: string): Promise<unknown[]> {
  return page.evaluate((connectorId) => {
    const doc = window.__paneDocs?.a;
    const block = doc?.getBlock(connectorId);
    return (
      (block?.attrs?.sectors as unknown[] | undefined) ??
      (doc?.toJSON().blocks[connectorId]?.attrs?.sectors as unknown[] | undefined) ??
      []
    );
  }, id);
}

test("the seeded's scene: the wrong-order's sectors stand the same route (the deterministic's stand)", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-live-reroute-1");
  try {
    await toCanvas(a, "a");
    const id = await seedOwnerScene(a);
    await expect(a.locator(`path[data-connector-id="${id}"]`)).toHaveCount(1, SETTLE);
    // The [h, v]'s chain's winner (the key's stand over the tie): the drop
    // over the start's column, the h's run over the fixed's (the y = −200's),
    // the v's drop over the fixed's (the x = −10's), the tail over the end's
    // stub's row (the tail's collapse stands the drawn's parity).
    expect(await dOf(a, id)).toBe("M -190 -60 L -172 -60 L -172 -200 L -10 -200 L -10 -80 L 20 -80");
    expect(await sectorsOf(a, id)).toHaveLength(2);
  } finally {
    await close();
  }
});

test("the vertical run stands draggable (the parallel's shift's stand)", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-live-reroute-2");
  try {
    await toCanvas(a, "a");
    const id = await seedOwnerScene(a);
    const center = await canvasCenter(a, "a");
    const before = await dOf(a, id);
    // The v run stands at the canvas's x = −10 (the screen's cx − 10), from
    // the y = −200's to the y = −80's: the press at the run's middle (the
    // y = −140's), the 20-px's right's shift.
    await a.mouse.move(center.x - 10, center.y - 140);
    await a.mouse.down();
    await a.mouse.move(center.x - 10 + 20, center.y - 140, { steps: 10 });
    const mid = await dOf(a, id);
    // The live's stand: the line's over the x = 10's (the 20-px's shift's
    // stand) — the auto's parts stand the live's re-route.
    expect(mid).toContain("L 10 -200");
    await a.mouse.up();
    const after = await dOf(a, id);
    await expect.poll(async () => (await dOf(a, id)) === after, SETTLE).toBe(true);
    // The commit's route stands the live's (the route's jump's absence on
    // the release's stand).
    expect(after).toBe(mid);
    expect(after).not.toBe(before);
    // The sectors' commit (the route's path's order's stand).
    expect(await sectorsOf(a, id)).toEqual([
      { axis: "h", offset: -200, from: [-172, -200], to: [10, -200] },
      { axis: "v", offset: 10, from: [10, -200], to: [10, -80] },
    ]);
  } finally {
    await close();
  }
});

test("the blocker's drag stands the LIVE's re-route (the crossing's absence's stand)", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-live-reroute-3");
  try {
    await toCanvas(a, "a");
    const id = await seedOwnerScene(a);
    const center = await canvasCenter(a, "a");
    const before = await dOf(a, id);
    // The blocker's center stands the canvas's (5, 25): the drag over the
    // (−172, −130)'s (the entrance's column's crossing over the drop's
    // path's stand).
    await a.mouse.move(center.x + 5, center.y + 25);
    await a.mouse.down();
    await a.mouse.move(center.x - 172, center.y - 130, { steps: 10 });
    const mid = await dOf(a, id);
    // The live's re-route (the obstacle's list stands the preview's box):
    // the entrance's column stands blocked — the route stands re-computed
    // over the frame's (the old's freeze's stand stands the crossing).
    expect(mid).not.toBe(before);
    expect(mid).not.toContain("L -172 -200");
    await a.mouse.up();
    const after = await dOf(a, id);
    await expect.poll(async () => (await dOf(a, id)) === after, SETTLE).toBe(true);
    expect(after).toBe(mid);
  } finally {
    await close();
  }
});

test("the end's figure's drag stands the line's live's follow (the tail's row's stand)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-live-reroute-4");
  try {
    await toCanvas(a, "a");
    const id = await seedOwnerScene(a);
    const center = await canvasCenter(a, "a");
    // The end's shape's center stands the canvas's (90, −80): the 60-px's
    // down's shift (the end's port stands the y = −20's row).
    await a.mouse.move(center.x + 90, center.y - 80);
    await a.mouse.down();
    await a.mouse.move(center.x + 90, center.y - 20, { steps: 10 });
    const mid = await dOf(a, id);
    // The live's follow: the tail's row stands the end's port's (the y = −20's
    // — the old's freeze's stand stands the frozen's y = −80's).
    expect(mid).toContain("L -10 -20 L 20 -20");
    await a.mouse.up();
    const after = await dOf(a, id);
    await expect.poll(async () => (await dOf(a, id)) === after, SETTLE).toBe(true);
    expect(after).toBe(mid);
  } finally {
    await close();
  }
});
