// The orthogonal connector's segment editing (the drawio-parity stand): a
// press on the line's straight run moves it PARALLEL to itself in the
// stepped canvas-px offsets; the release commits the reader's route as the
// line's stored bends (one updateBlock, the automatic avoidance off) and the
// parallel runs aligned into one line merge. The bend-point dots stand the
// STRAIGHT line only — the variant switch drops the stored bends.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasCenter, canvasView, toCanvas, twoPanes } from "./helpers";

test.setTimeout(45_000);

interface Seeded {
  left: string;
  right: string;
  connector: string;
}

/** The two shapes + the line between their ports (the given variant/bends). */
async function seedLine(
  page: Page,
  options: { variant?: "straight" | "orthogonal" | "curved"; bends?: [number, number][]; label?: string } = {}
): Promise<Seeded> {
  return page.evaluate(({ variant, bends, label }) => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    const json = doc.toJSON();
    const surfaceId = Object.entries(json.blocks).find(([, block]) => block.type === "surface")?.[0];
    const surface = surfaceId ?? doc.insertBlock("surface");
    const left = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(left, { x: -300, y: 0, w: 100, h: 100 });
    const right = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(right, { x: 300, y: 0, w: 100, h: 100 });
    const attrs: Record<string, unknown> = {
      start: { blockId: left, port: "east" },
      end: { blockId: right, port: "west" },
    };
    if (variant !== undefined) attrs.variant = variant;
    if (bends !== undefined) attrs.points = bends;
    if (label !== undefined) attrs.label = label;
    const connector = doc.insertBlock("connector", attrs as never, { parent: surface });
    return { left, right, connector };
  }, options);
}

/** The connector's rendered path + its stored data (the bends / the sectors
 *  — the sector's model's commit's stand over the drag's release). */
async function lineOf(page: Page): Promise<{ d: string; points: [number, number][]; sectors: unknown[] }> {
  return page.evaluate(() => {
    const line = document.querySelector<SVGPathElement>("path[data-connector-id]");
    const doc = window.__paneDocs?.a;
    const json = doc?.toJSON() ?? { blocks: {} };
    const block = Object.values(json.blocks).find((entry) => entry.type === "connector");
    return {
      d: line?.getAttribute("d") ?? "",
      points: (block?.attrs?.points as [number, number][] | undefined) ?? [],
      sectors: (block?.attrs?.sectors as unknown[] | undefined) ?? [],
    };
  });
}

/** Drags the run at `from` to `to` (screen px) with the intermediate steps. */
async function dragRun(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
}

test("the orthogonal run drags parallel and commits the reader's route", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-segment");
  try {
    await toCanvas(a, "a");
    const { connector } = await seedLine(a, { variant: "orthogonal" });
    const view = canvasView(a, "a");
    await expect(view.locator("path[data-connector-id]")).toHaveCount(1, SETTLE);
    const center = await canvasCenter(a, "a");

    // The select (a press on the line's run + a release without a drag stands
    // the no-op commit).
    await a.mouse.click(center.x + 100, center.y);
    await expect(view.locator('[data-slot="docblocks/connector-toolbar"]')).toBeVisible(SETTLE);
    expect((await lineOf(a)).points).toEqual([]);

    // The parallel move of the middle run: the press at the run's midpoint,
    // the drag down by 40 px (four 10-px steps).
    const before = (await lineOf(a)).d;
    await dragRun(a, { x: center.x, y: center.y }, { x: center.x, y: center.y + 40 });
    await expect.poll(async () => (await lineOf(a)).sectors.length, SETTLE).toBeGreaterThan(0);
    const after = await lineOf(a);
    expect(after.d).not.toBe(before);
    // The dragged run stands the FIXED sector (the y = 40's carrier line —
    // the stepped move); the auto's parts stand auto (the points' stand
    // dropped — the sector's model's data).
    expect(after.points).toEqual([]);
    expect(after.sectors).toEqual([
      {
        axis: "h",
        offset: 40,
        from: [-232, 40],
        to: [232, 40],
      },
    ]);
    // The fixed route stands the reader's: the automatic avoidance is off (a
    // straight run over the sector's line, no detour).
    expect(after.d).toContain("L");

    // The one-step undo returns the automatic route (the attr drops).
    await a.evaluate(() => window.__paneDocs?.a?.undo());
    await expect.poll(async () => (await lineOf(a)).sectors, SETTLE).toEqual([]);
    void connector;
  } finally {
    await close();
  }
});

test("the parallel runs aligned into one line merge (the bends drop)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-segment-merge");
  try {
    await toCanvas(a, "a");
    // The reader's own route already: the Z with the middle run at y = -40.
    await seedLine(a, {
      variant: "orthogonal",
      bends: [
        [-232, -40],
        [232, -40],
      ],
    });
    const view = canvasView(a, "a");
    await expect(view.locator("path[data-connector-id]")).toHaveCount(1, SETTLE);
    const center = await canvasCenter(a, "a");
    await a.mouse.click(center.x, center.y - 40);
    await expect(view.locator('[data-slot="docblocks/connector-toolbar"]')).toBeVisible(SETTLE);

    // The middle run down onto the ports' line: the route flattens, the two
    // parallel runs become one piece (the points' stand dropped — the
    // dragged run stands the fixed's sector over the ports' own line: the
    // extent's stand, the line stands straight through the sector's data).
    await dragRun(a, { x: center.x, y: center.y - 40 }, { x: center.x, y: center.y });
    await expect.poll(async () => (await lineOf(a)).points, SETTLE).toEqual([]);
    expect((await lineOf(a)).sectors).toEqual([
      {
        axis: "h",
        offset: 0,
        from: [-232, 0],
        to: [232, 0],
      },
    ]);
    // The line stands the straight run between the ports (every vertex on
    // the ports' line — the auto route over the aligned pair).
    const d = (await lineOf(a)).d;
    expect(d.startsWith("M -250 0")).toBe(true);
    expect(d.endsWith("L 250 0")).toBe(true);
    const ys = d
      .replace(/[A-Za-z]/g, " ")
      .split(/\s+/)
      .map(Number.parseFloat)
      .filter((value) => Number.isFinite(value))
      .filter((_, index) => index % 2 === 1);
    expect(ys.every((y) => y === 0)).toBe(true);
  } finally {
    await close();
  }
});

test("the bend point stands the straight line only; the variant switch drops the bends", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-segment-variant");
  try {
    await toCanvas(a, "a");
    await seedLine(a);
    const view = canvasView(a, "a");
    await expect(view.locator("path[data-connector-id]")).toHaveCount(1, SETTLE);
    const center = await canvasCenter(a, "a");
    await a.mouse.click(center.x + 100, center.y);
    const toolbar = view.locator('[data-slot="docblocks/connector-toolbar"]');
    await expect(toolbar).toBeVisible(SETTLE);

    // The straight line stands the bend action.
    await expect(toolbar.locator('[data-slot="docblocks/connector-toolbar-bend"]')).toHaveCount(1);
    await toolbar.locator('[data-slot="docblocks/connector-toolbar-bend"]').click();
    await expect.poll(async () => (await lineOf(a)).points.length, SETTLE).toBe(1);

    // The orthogonal switch drops the stored bend (and the dots with it).
    await toolbar.locator('[data-slot="docblocks/connector-toolbar-orthogonal"]').click();
    await expect.poll(async () => (await lineOf(a)).points, SETTLE).toEqual([]);
    await expect(view.locator('[data-slot="docblocks/connector-waypoints"]')).toHaveCount(0);
    // The orthogonal line stands the segment editing instead of the dots.
    await expect(toolbar.locator('[data-slot="docblocks/connector-toolbar-bend"]')).toHaveCount(0);

    // The curved switch keeps the line bend-less too.
    await toolbar.locator('[data-slot="docblocks/connector-toolbar-curved"]').click();
    await expect.poll(async () => (await lineOf(a)).d, SETTLE).toContain("C ");
    expect((await lineOf(a)).points).toEqual([]);
  } finally {
    await close();
  }
});

/** The label chip's screen center (the chip's translate(-50%, -50%) stand
 *  over its seat — the center's parity over the drawn line's own). */
async function chipCenter(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.locator("[data-connector-label]").first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("the label's chip follows the line over the parallel's drag (the live's sector's seat)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-connector-segment-label");
  try {
    await toCanvas(a, "a");
    await seedLine(a, { variant: "orthogonal", label: "seat" });
    const view = canvasView(a, "a");
    await expect(view.locator("path[data-connector-id]")).toHaveCount(1, SETTLE);
    const chip = a.locator("[data-connector-label]");
    await expect(chip).toHaveCount(1, SETTLE);
    const center = await canvasCenter(a, "a");

    // The straight line's own seat (the y = 0's run's mid — the canvas's
    // center). The first's parallel's drag (the NEW sector's stand: the
    // y = 40's fixed line's commit).
    await dragRun(a, { x: center.x, y: center.y }, { x: center.x, y: center.y + 40 });
    await expect.poll(async () => (await lineOf(a)).sectors.length, SETTLE).toBeGreaterThan(0);
    const seated = await chipCenter(a);
    expect(seated.x).toBeCloseTo(center.x, 0);
    expect(seated.y).toBeCloseTo(center.y + 40, 0);

    // The second's drag (the fixed's run's own shift, the live's stand):
    // the chip's follow mid-drag (the line's live's rebuild's stand), the
    // settle over the release's commit (the y = 80's fixed line).
    await a.mouse.move(center.x, center.y + 40);
    await a.mouse.down();
    await a.mouse.move(center.x, center.y + 80, { steps: 8 });
    const midDrag = await chipCenter(a);
    expect(midDrag.y).toBeCloseTo(center.y + 80, 0);
    await a.mouse.up();
    await expect.poll(async () => (await chipCenter(a)).y, SETTLE).toBeCloseTo(center.y + 80, 0);
    expect((await lineOf(a)).sectors[0]).toEqual({
      axis: "h",
      offset: 80,
      from: [-232, 80],
      to: [232, 80],
    });
  } finally {
    await close();
  }
});
