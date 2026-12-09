// The shape's border controls: the
// width's FigureBorderSelector (the 1–4 px dots, the handle's drag
// SNAPS to the nearest dot — one updateBlock per stand) and the style
// menu (the solid / the dashed / the no-border — the stroke's "none"
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, canvasView, seedShape, switchPaneView, twoPanes } from "./helpers";

/** Seeds one rect shape on the pane's doc. */

/** Click-selects the shape (the press on its left edge's band — the
 * explicitly transparent figure's press zone is its outline, not its
 * box). */
async function selectShape(page: Page, client: "a" | "b", id: string): Promise<void> {
  const wrapper = canvasView(page, client).locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`);
  const box = (await wrapper.boundingBox())!;
  await page.mouse.click(box.x + 1, box.y + box.height / 2);
  await expect(page.getByRole("toolbar", { name: "Shape options" })).toBeVisible();
}

function shapeAttrs(page: Page, client: "a" | "b", id: string): Promise<Record<string, unknown>> {
  return page.evaluate(
    ({ which, id }) => {
      const docs = window.__paneDocs;
      const doc = (which === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      const block = doc.getBlock(id);
      if (block === null || block.type !== "shape") throw new Error("the shape is missing");
      return (block.attrs ?? {}) as Record<string, unknown>;
    },
    { which: client, id }
  );
}

test.describe("the border's controls", () => {
  test("the width's selector drags to the nearest dot (one updateBlock per stand, the sync stands)", async ({
    browser,
  }) => {
    const { a, b, close } = await twoPanes(browser, "border-width");
    // switchPaneView stands the canvas view's visible signal; the later
    // interactions carry their own readiness assertions (no fixed reflow wait).
    await switchPaneView(a, "a", "canvas");

    const id = await seedShape(a, "a", { variant: "rect", fill: "none" });
    await selectShape(a, "a", id);

    const slider = a.getByRole("slider", { name: "Shape border width" });
    const box = (await slider.boundingBox())!;
    // The handle stands at 25% (the default 2 px = the second dot of the
    // 1–4 stand); the drag to the right edge's dot = the 4 px.
    const y = box.y + box.height / 2;
    await a.mouse.move(box.x + box.width * 0.25, y);
    await a.mouse.down();
    await a.mouse.move(box.x + box.width * 0.5, y, { steps: 3 });
    await a.mouse.move(box.x + box.width * 0.95, y, { steps: 3 });
    await a.mouse.up();
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeWidth: 4 });
    // B converges over the wire — wait for the stand (a one-shot read can
    // catch B mid-convergence under full-suite load).
    await expect.poll(() => shapeAttrs(b, "b", id), SETTLE).toMatchObject({ strokeWidth: 4 });

    // The drag back to the left edge's dot = the 1 px.
    await a.mouse.move(box.x + box.width * 0.95, y);
    await a.mouse.down();
    await a.mouse.move(box.x + box.width * 0.5, y, { steps: 3 });
    await a.mouse.move(box.x + box.width * 0.02, y, { steps: 3 });
    await a.mouse.up();
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeWidth: 1 });
    await expect.poll(() => shapeAttrs(b, "b", id), SETTLE).toMatchObject({ strokeWidth: 1 });

    // The live snap writes one updateBlock per snapped stand (the write
    // fires only on the index change), so the undo chain steps the stands
    // back one by one: the first undo leaves a stand different from the
    // last's (the 1 px), and the full chain returns the attr to the
    // absent stand (one step per write).
    await a.evaluate(
      ({ which }) => {
        const docs = window.__paneDocs;
        const doc = (which === "a" ? docs?.a : docs?.b)!;
        doc.undo();
      },
      { which: "a" }
    );
    const afterUndo = await shapeAttrs(a, "a", id);
    expect(afterUndo["strokeWidth"]).not.toBe(1);
    expect(Number(afterUndo["strokeWidth"])).toBeGreaterThanOrEqual(1);
    expect(Number(afterUndo["strokeWidth"])).toBeLessThanOrEqual(4);

    let steps = 0;
    while (steps < 10 && (await shapeAttrs(a, "a", id))["strokeWidth"] !== undefined) {
      await a.evaluate(
        ({ which }) => {
          const docs = window.__paneDocs;
          const doc = (which === "a" ? docs?.a : docs?.b)!;
          doc.undo();
        },
        { which: "a" }
      );
      steps++;
    }
    expect(steps).toBeLessThan(10);
    expect((await shapeAttrs(a, "a", id))["strokeWidth"]).toBeUndefined();

    await close();
  });

  test("the width's selector steps by the keyboard (the Tab's reach + the arrows, the sync stands)", async ({
    browser,
  }) => {
    const { a, b, close } = await twoPanes(browser, "border-keyboard");
    await switchPaneView(a, "a", "canvas");

    const id = await seedShape(a, "a", { variant: "rect", fill: "none" });
    await selectShape(a, "a", id);

    // The keyboard's path: from the stroke-color trigger (the control
    // before the slider), a single Tab stands the focus on the slider
    // (the tabIndex 0 stand — the slider was unreachable by the Tab
    // before the fix).
    await a.getByRole("button", { name: "Shape stroke color" }).focus();
    await a.keyboard.press("Tab");
    expect(await a.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("slider");

    // The arrows step the dots (the default 2 px = the second dot).
    await a.keyboard.press("ArrowRight");
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeWidth: 3 });
    await expect.poll(() => shapeAttrs(b, "b", id), SETTLE).toMatchObject({ strokeWidth: 3 });
    await a.keyboard.press("End");
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeWidth: 4 });
    await a.keyboard.press("Home");
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeWidth: 1 });

    await close();
  });

  test("the style menu applies the dashed / the no-border (one updateBlock each, the svg stands in both panes)", async ({
    browser,
  }) => {
    const { a, b, close } = await twoPanes(browser, "border-style");
    // Both panes stand in the canvas view: the page view filters the
    // surface out, so the shape's svg stands in the canvas view's
    // canvas-item only.
    await switchPaneView(a, "a", "canvas");
    await switchPaneView(b, "b", "canvas");

    const id = await seedShape(a, "a", { variant: "rect", fill: "none" });
    await selectShape(a, "a", id);

    // The stand: the solid line is the checked entry (the default's).
    await a.getByLabel("Shape border style").click();
    const menu = a.getByRole("menu");
    await expect(menu.getByRole("menuitemcheckbox", { name: "Solid line" })).toBeChecked();

    // The dashed: the strokeStyle's "dash" (the svg's dasharray stands).
    await menu.getByRole("menuitemcheckbox", { name: "Dashed" }).click();
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeStyle: "dash" });
    await expect(b.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"] svg g`)).toHaveAttribute(
      "stroke-dasharray",
      /.+/
    );

    // The no-border: the stroke's "none" (the width / the style attrs
    // stand — the existing idiom of the palette's "No color"). The menu
    // reopens after the close stands (the exit animation — a trigger
    // click mid-close toggles it back off).
    await expect(a.getByRole("menu")).toHaveCount(0);
    await a.getByLabel("Shape border style").click();
    await a.getByRole("menuitemcheckbox", { name: "No border" }).click();
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ stroke: "none", strokeStyle: "dash" });
    await expect(b.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"] svg g`)).toHaveAttribute(
      "stroke",
      "none"
    );

    // One undo step per apply: the undo brings the dashed's stand back.
    await a.evaluate(
      ({ which }) => {
        const docs = window.__paneDocs;
        const doc = (which === "a" ? docs?.a : docs?.b)!;
        doc.undo();
      },
      { which: "a" }
    );
    expect(await shapeAttrs(a, "a", id)).not.toHaveProperty("stroke", "none");

    await close();
  });

  test("the width's selector stands the filled-progress accent (the fill + the dots at/left; the dark stand)", async ({
    browser,
  }) => {
    const { a, close } = await twoPanes(browser, "border-accent");
    await switchPaneView(a, "a", "canvas");

    const id = await seedShape(a, "a", { variant: "rect", fill: "none" });
    await selectShape(a, "a", id);
    const slider = a.getByRole("slider", { name: "Shape border width" });

    // The accent stand's read (the fill's width + the colors, the rgb's
    // luminance through a 1px canvas — the theme token's resolved stand).
    const readStand = () =>
      slider.evaluate((el) => {
        const toLum = (color: string) => {
          const c = document.createElement("canvas");
          c.width = c.height = 1;
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
          return 0.299 * r + 0.587 * g + 0.114 * b;
        };
        const fill = Array.from(el.querySelectorAll("div")).find((d) => d.style.width !== "");
        const base = Array.from(el.querySelectorAll("div")).find((d) => d.style.width === "");
        const dots = Array.from(el.querySelectorAll<HTMLElement>("span.rounded-full")).filter((d) =>
          d.className.includes("size-1")
        );
        const accent = fill !== undefined ? getComputedStyle(fill).backgroundColor : "";
        const border = base !== undefined ? getComputedStyle(base).backgroundColor : "";
        return {
          valuenow: Number(el.getAttribute("aria-valuenow")),
          fillWidth: fill !== undefined ? parseFloat(fill.style.width) : null,
          accent,
          border,
          accentLum: toLum(accent),
          dotColors: dots.map((d) => getComputedStyle(d).backgroundColor),
          dotCount: dots.length,
        };
      });

    // Drag from the left edge's dot to the target's ratio (the snap stands
    // the nearest dot — the final stand is the drag's release).
    const dragTo = async (ratio: number) => {
      const before = await slider.getAttribute("aria-valuenow");
      const box = (await slider.boundingBox())!;
      const y = box.y + box.height / 2;
      await a.mouse.move(box.x + box.width * 0.02, y);
      await a.mouse.down();
      await a.mouse.move(box.x + box.width * ratio, y, { steps: 4 });
      await a.mouse.up();
      // The release's commit stands on the slider's valuenow (the snapped
      // index's aria — no fixed settle).
      await expect.poll(async () => await slider.getAttribute("aria-valuenow"), SETTLE).not.toBe(before);
    };

    // Light theme (the harness loads dark by default — clear it).
    await a.evaluate(() => document.documentElement.classList.remove("dark"));

    // The default stand (2 px = index 1): the fill's width 33%, the dots 0–1
    // the accent, 2–3 the border; the accent differs from the border.
    let stand = await readStand();
    expect(stand.valuenow).toBe(1);
    expect(stand.fillWidth).toBeCloseTo((1 / 3) * 100, 1);
    expect(stand.accent).not.toBe(stand.border);
    expect(stand.dotCount).toBe(4);
    stand.dotColors.forEach((color, i) => {
      expect(color, `dot ${i} at the 2 px stand`).toBe(i <= 1 ? stand.accent : stand.border);
    });

    // 4 px (index 3): the fill's width 100%, every dot the accent.
    await dragTo(0.95);
    stand = await readStand();
    expect(stand.valuenow).toBe(3);
    expect(stand.fillWidth).toBeCloseTo(100, 1);
    stand.dotColors.forEach((color) => expect(color).toBe(stand.accent));
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeWidth: 4 });

    // 1 px (index 0): the fill's width 0 (the whole line the border), only
    // the leftmost dot the accent.
    await dragTo(0.02);
    stand = await readStand();
    expect(stand.valuenow).toBe(0);
    expect(stand.fillWidth).toBeCloseTo(0, 1);
    stand.dotColors.forEach((color, i) => {
      expect(color, `dot ${i} at the 1 px stand`).toBe(i === 0 ? stand.accent : stand.border);
    });
    expect(await shapeAttrs(a, "a", id)).toMatchObject({ strokeWidth: 1 });

    // 3 px (index 2): the fill's width 66%, the dots 0–2 the accent.
    await dragTo(0.65);
    stand = await readStand();
    expect(stand.valuenow).toBe(2);
    expect(stand.fillWidth).toBeCloseTo((2 / 3) * 100, 1);
    stand.dotColors.forEach((color, i) => {
      expect(color, `dot ${i} at the 3 px stand`).toBe(i <= 2 ? stand.accent : stand.border);
    });

    // Dark theme: the accent stands the theme token (the bright stand,
    // visible over the dark background, not a hardcoded color).
    await a.evaluate(() => document.documentElement.classList.add("dark"));
    // The theme flip's computed stand: the accent's luminance polls to the
    // theme token's bright stand (no fixed settle).
    await expect.poll(async () => (await readStand()).accentLum, SETTLE).toBeGreaterThan(160);
    stand = await readStand();
    expect(stand.accent).not.toBe(stand.border);

    await close();
  });
});
