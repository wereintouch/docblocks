// The table's handle chips stand pointer-events-none until the table's
// hover stands: a press over a handle seeds the hover from a cell first
// (the handle band itself does not set the hover).
import { type Page, expect } from "@playwright/test";

/** The row / column handle chip's selector (the hover's stand brings its pointer-events on). */
const rowChipSel = (index: number) => `[data-slot="docblocks/table-row-handle"][data-index="${index}"]`;
const colChipSel = (index: number) => `[data-slot="docblocks/table-col-handle"][data-index="${index}"]`;

/**
 * Seeds the table's hover from a cell (the handles' chips need it to stand
 * pointer-events on — the handle band itself does not set the hover) and
 * waits for the SPECIFIC chip to stand (a stale hover keeps the other chips
 * on — waiting for any of them would resolve before the new hover lands).
 */
async function seedHover(page: Page, cellIndex: number, chipSel: string): Promise<void> {
  const cellBox = await page.locator("td").nth(cellIndex).boundingBox();
  if (cellBox === null) throw new Error("the cell has no box");
  const cx = cellBox.x + cellBox.width / 2;
  const cy = cellBox.y + cellBox.height / 2;
  // An exiting overlay can swallow the first moves; retry the hover until
  // the specific chip accepts pointer events.
  await expect
    .poll(
      async () => {
        await page.mouse.move(cx, cy);
        await page.mouse.move(cx + 1, cy);
        return page.evaluate((sel) => {
          const chip = document.querySelector(sel);
          return chip !== null && getComputedStyle(chip).pointerEvents !== "none";
        }, chipSel);
      },
      { message: `hover enables ${chipSel}`, timeout: 2_000, intervals: [50] }
    )
    .toBe(true);
}

export { colChipSel, rowChipSel, seedHover };
