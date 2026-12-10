import { expect, test } from "@playwright/test";

import {
  SETTLE,
  blockShapes,
  canvasCenter,
  canvasView,
  expectStays,
  screenAtZoom,
  seedShape,
  toCanvas,
  twoPanes,
} from "./helpers";

test("marquee across text avoids native selection while inline editing retains it", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "canvas-marquee-text");
  try {
    await toCanvas(a, "a");
    const id = await seedShape(
      a,
      "a",
      { variant: "rect", text: "Marquee selection text" },
      {
        x: 600,
        y: 0,
        w: 200,
        h: 100,
      }
    );
    const view = canvasView(a, "a");
    const item = view.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`);
    await expect(item).toBeVisible(SETTLE);
    const toolbar = a.getByRole("toolbar", { name: "Canvas zoom" });
    for (let i = 0; i < 5; i += 1) await toolbar.getByLabel("Zoom out").click();
    await expect(toolbar.getByLabel("Reset zoom")).toHaveText("50%");

    const center = await canvasCenter(a, "a");
    const start = screenAtZoom(center, 400, -80, 0.5);
    const end = screenAtZoom(center, 800, 80, 0.5);
    const text = item.locator('[data-slot="docblocks/shape-text"]');
    const textBox = await text.boundingBox();
    expect(textBox).not.toBeNull();
    const middle = { x: textBox!.x + textBox!.width / 2, y: textBox!.y + textBox!.height / 2 };
    await a.mouse.move(start.x, start.y);
    await a.mouse.down();
    await a.mouse.move(middle.x, middle.y, { steps: 8 });
    await expectStays(async () => expect(await a.evaluate(() => window.getSelection()?.toString())).toBe(""));
    await a.mouse.move(end.x, end.y, { steps: 8 });
    await expectStays(async () => expect(await a.evaluate(() => window.getSelection()?.toString())).toBe(""));
    await a.mouse.up();
    await expectStays(async () => expect(await a.evaluate(() => window.getSelection()?.toString())).toBe(""));
    await expect(item).toHaveAttribute("data-selected", "true");
    await expect(view).toBeFocused();
    await a.keyboard.press("ArrowRight");
    await expect.poll(async () => (await blockShapes(a, "a"))[id]?.geometry?.x, SETTLE).toBe(610);

    await item.locator('[data-slot="docblocks/shape-text-target"]').dblclick();
    const edit = view.locator('[data-slot="docblocks/shape-text-edit"]');
    await expect(edit).toBeVisible();
    await expect(edit).toBeFocused();
    const word = await edit.evaluate((el) => {
      const textNode = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
      const range = el.ownerDocument.createRange();
      range.setStart(textNode, 0);
      range.setEnd(textNode, "Marquee".length);
      const rect = range.getBoundingClientRect();
      return { left: rect.left, right: rect.right, y: rect.top + rect.height / 2 };
    });
    await a.mouse.move(word.left + 0.5, word.y);
    await a.mouse.down();
    await a.mouse.move(word.right - 0.5, word.y, { steps: 8 });
    await a.mouse.up();
    await expect.poll(() => a.evaluate(() => window.getSelection()?.toString()), SETTLE).toBe("Marquee");
    await expect(edit).toBeFocused();
    await a.keyboard.press("Escape");

    await a.mouse.click(start.x, start.y);
    await expect(view).toBeFocused();
    await a.keyboard.press("ArrowRight");
    await expect(item).toHaveAttribute("data-kb-focused", "true");
  } finally {
    await close();
  }
});
