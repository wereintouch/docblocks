// The selected connector's toolbar keeps its endpoint handles interactive.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, toCanvas, twoPanes } from "./helpers";

/** The connector block between the surface's shapes (the first such child). */
async function connectorOf(page: Page, client: "a" | "b"): Promise<string | null> {
  return page.evaluate(
    ({ client }) => {
      const docs = window.__paneDocs;
      const doc = (client === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) return null;
      const json = doc.toJSON();
      const surfaceId = Object.entries(json.blocks).find(([, block]) => block.type === "surface")?.[0];
      if (surfaceId === undefined) return null;
      const surface = json.blocks[surfaceId];
      if (surface === undefined) return null;
      const connectorId = surface.children?.find((id: string) => json.blocks[id]?.type === "connector");
      return connectorId ?? null;
    },
    { client }
  );
}

/** The line's screen midpoint (the hit path's bbox center). */
async function lineMid(page: Page, client: "a" | "b", id: string): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ client, id }) => {
      const view = document.querySelector(`[data-testid="doc-${client}"] [data-slot="docblocks/canvas-view"]`);
      if (view === null) throw new Error("the canvas view is missing");
      const path = view.querySelector<SVGPathElement>(`[data-connector-id="${id}"]`);
      if (path === null) throw new Error("the connector line is missing");
      const box = path.getBBox();
      const viewBox = view.getBoundingClientRect();
      return {
        x: viewBox.left + viewBox.width / 2 + (box.x + box.width / 2),
        y: viewBox.top + viewBox.height / 2 + (box.y + box.height / 2),
      };
    },
    { client, id }
  );
}

async function connectorAttrs(
  page: Page,
  client: "a" | "b",
  id: string
): Promise<{ variant: string | undefined; strokeWidth: number | undefined } | null> {
  return page.evaluate(
    ({ client, id }) => {
      const docs = window.__paneDocs;
      const doc = (client === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) return null;
      const block = doc.getBlock(id);
      if (block === null || block.type !== "connector") return null;
      const variant = block.attrs?.variant;
      const strokeWidth = block.attrs?.strokeWidth;
      return {
        variant: typeof variant === "string" ? variant : undefined,
        strokeWidth: typeof strokeWidth === "number" ? strokeWidth : undefined,
      };
    },
    { client, id }
  );
}

/** The screen position of the connector's endpoint handle circle (its center). */
async function endpointScreen(
  page: Page,
  client: "a" | "b",
  id: string,
  which: "start" | "end"
): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    ({ client, id, which }) => {
      const view = document.querySelector(`[data-testid="doc-${client}"] [data-slot="docblocks/canvas-view"]`);
      if (view === null) return null;
      const circle = view.querySelector<SVGCircleElement>(
        `[data-connector-endpoint="${which}"][data-connector-endpoint-id="${id}"] circle:nth-child(2)`
      );
      if (circle === null) return null;
      const r = circle.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    { client, id, which }
  );
}

/** The topmost element at a screen point (what a click there would hit). */
async function topmostAt(page: Page, x: number, y: number): Promise<{ isHandle: boolean; isToolbar: boolean } | null> {
  return page.evaluate(
    ({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      if (el === null) return null;
      return {
        isHandle: el.tagName === "circle" && el.closest('[data-slot="docblocks/connector-handles"]') !== null,
        isToolbar: el.closest('[data-slot="docblocks/connector-toolbar"]') !== null,
      };
    },
    { x, y }
  );
}

test("an unavoidable toolbar collision exposes only the connector stroke and handles", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "cvs-conn-collision");
  try {
    await toCanvas(a, "a");
    await a.evaluate(() => {
      const doc = window.__paneDocs?.a;
      if (!doc) throw new Error("the pane's doc is not mounted");
      const surface =
        Object.entries(doc.toJSON().blocks).find(([, block]) => block.type === "surface")?.[0] ??
        doc.insertBlock("surface");
      doc.insertBlock(
        "connector",
        { start: { x: -400, y: 0 }, end: { x: 400, y: 0 }, points: [[0, 0]] },
        { parent: surface }
      );
    });
    const id = (await connectorOf(a, "a"))!;
    const mid = await lineMid(a, "a", id);
    await a.mouse.click(mid.x + 80, mid.y);
    const view = a.locator('[data-testid="doc-a"] [data-slot="docblocks/canvas-view"]');
    const hit = view.locator('[data-slot="docblocks/connector-toolbar-hit-area"]');
    await expect(hit).toHaveCount(0);
    await view.evaluate((element) => {
      element.style.height = "30px";
    });
    await expect(hit).toBeVisible();
    const box = (await hit.boundingBox())!;
    const viewBox = (await view.boundingBox())!;
    const results = await a.evaluate(
      ({ x, y, centerX }) => {
        const at = (px: number, py: number) => document.elementFromPoint(px, py);
        return {
          stroke: !!at(x + 30, y + 15)?.closest('[data-slot="docblocks/connector-toolbar-hit-area"]'),
          toolbar: !!at(x + 30, y + 29)?.closest('[data-slot="docblocks/connector-toolbar"]'),
          waypoint: !!at(centerX, y + 15)?.closest('[data-slot="docblocks/connector-waypoints"]'),
        };
      },
      { x: box.x, y: box.y, centerX: viewBox.x + viewBox.width / 2 }
    );
    expect(results.stroke).toBe(true);
    expect(results.toolbar).toBe(true);
    expect(results.waypoint).toBe(true);

    await a.mouse.dblclick(box.x + 30, box.y + 15);
    await expect(view.locator('[data-slot="docblocks/connector-label-edit"]')).toBeVisible();
    await a.keyboard.press("Escape");
    await expect(view.locator('[data-slot="docblocks/connector-label-edit"]')).toHaveCount(0);

    const waypoint = view.locator(`[data-connector-waypoint-id="${id}"]`);
    const waypointBox = (await waypoint.boundingBox())!;
    const waypointX = waypointBox.x + waypointBox.width / 2;
    const waypointY = waypointBox.y + waypointBox.height / 2;
    await a.mouse.move(waypointX, waypointY);
    await a.mouse.down();
    await a.mouse.move(waypointX + 60, waypointY + 40, { steps: 8 });
    await a.mouse.up();
    await expect
      .poll(
        () =>
          a.evaluate((connectorId) => {
            const block = window.__paneDocs?.a?.getBlock(connectorId);
            return block?.type === "connector" ? block.attrs?.points : null;
          }, id),
        SETTLE
      )
      .toEqual([[60, 40]]);

    const toolbar = view.locator('[data-slot="docblocks/connector-toolbar"]');
    const orthogonal = toolbar.getByLabel("Orthogonal line");
    const buttonBox = (await orthogonal.boundingBox())!;
    const buttonPoint = { x: buttonBox.x + buttonBox.width / 2, y: box.y + 7 };
    expect(
      await orthogonal.evaluate(
        (button, point) => button.contains(document.elementFromPoint(point.x, point.y)),
        buttonPoint
      )
    ).toBe(true);
    await a.mouse.click(buttonPoint.x, buttonPoint.y);
    await expect
      .poll(() => connectorAttrs(a, "a", id), SETTLE)
      .toEqual(expect.objectContaining({ variant: "orthogonal" }));
  } finally {
    await close();
  }
});

test("a short vertical connector keeps its endpoint handles usable", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "cvs-conn-zorder");
  try {
    await toCanvas(a, "a");
    await toCanvas(b, "b");
    // The short vertical route leaves little room for its toolbar.
    await a.evaluate(() => {
      const doc = window.__paneDocs?.a;
      if (doc === undefined || doc === null) throw new Error("the pane's doc is not mounted");
      const json = doc.toJSON();
      const surfaceId =
        Object.entries(json.blocks).find(([, block]) => block.type === "surface")?.[0] ?? doc.insertBlock("surface");
      const top = doc.insertBlock("shape", { variant: "rect" }, { parent: surfaceId });
      doc.setGeometry(top, { x: 0, y: -50, w: 120, h: 60 });
      const bottom = doc.insertBlock("shape", { variant: "rect" }, { parent: surfaceId });
      doc.setGeometry(bottom, { x: 0, y: 50, w: 120, h: 60 });
      doc.insertBlock(
        "connector",
        { start: { blockId: top, port: "south" }, end: { blockId: bottom, port: "north" } },
        { parent: surfaceId }
      );
    });
    const connId = (await connectorOf(a, "a"))!;
    // The line's click selects it: the toolbar + the endpoint handles stand.
    const mid = await lineMid(a, "a", connId);
    await a.mouse.click(mid.x, mid.y);
    const toolbar = a.locator(`[data-testid="doc-a"] [data-slot="docblocks/connector-toolbar"]`);
    await expect(toolbar).toBeVisible();
    const startHandle = a.locator(
      `[data-connector-endpoint="start"][data-connector-endpoint-id="${connId}"] circle:nth-child(2)`
    );
    await expect(startHandle).toHaveCount(1);

    const start = (await endpointScreen(a, "a", connId, "start"))!;
    const topAtStart = await topmostAt(a, start.x, start.y);
    expect(topAtStart?.isToolbar).toBe(false);
    expect(topAtStart?.isHandle).toBe(true);

    // Both endpoints remain available for re-anchoring.
    const end = (await endpointScreen(a, "a", connId, "end"))!;
    const topAtEnd = await topmostAt(a, end.x, end.y);
    expect(topAtEnd?.isHandle).toBe(true);
    expect(topAtEnd?.isToolbar).toBe(false);

    await a.mouse.move(start.x, start.y);
    await a.mouse.down();
    await a.mouse.move(start.x + 80, start.y - 20, { steps: 5 });
    await a.mouse.up();
    await expect.poll(async () => endpointScreen(a, "a", connId, "start"), SETTLE).not.toEqual(start);

    const slider = toolbar.getByRole("slider");
    const sliderBox = (await slider.boundingBox())!;
    await a.mouse.click(sliderBox.x + sliderBox.width - 1, sliderBox.y + sliderBox.height / 2);
    await expect
      .poll(async () => connectorAttrs(b, "b", connId), SETTLE)
      .toEqual(expect.objectContaining({ strokeWidth: 4 }));

    // The menu is interactive: a pick commits over the wire (the variant
    // stands on the other pane), not a port press.
    await toolbar.getByLabel("Orthogonal line").click();
    await expect
      .poll(async () => connectorAttrs(b, "b", connId), SETTLE)
      .toEqual(expect.objectContaining({ variant: "orthogonal" }));
  } finally {
    await close();
  }
});
