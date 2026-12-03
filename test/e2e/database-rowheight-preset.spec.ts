// The data-row height's preset's stand over the block's `rowHeight` attr:
// the toolbar's picker's commits (the check's parity, the trigger's mark),
// the grid's track's height (the normal's fixed stand over the derived's
// line-box's metric), and the text cell's line-clamp.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

interface RowHeightRead {
  trackPx: number;
  lineClamp: string;
  active: string | null;
}

/** The grid's track's height + the first cell's clamp + the trigger's mark
 * (the one read's stand). */
async function readRowHeight(page: Page): Promise<RowHeightRead> {
  return page.evaluate(() => {
    const grid = document.querySelector("[data-slot='docblocks/database-table']");
    const display = document.querySelector("[data-slot='docblocks/database-cell-display']");
    const trigger = document.querySelector("[data-slot='docblocks/database-row-height']");
    return {
      trackPx: grid === null ? -1 : parseFloat(getComputedStyle(grid).gridAutoRows),
      lineClamp: display === null ? "absent" : getComputedStyle(display).webkitLineClamp,
      active: trigger === null ? null : trigger.getAttribute("data-active"),
    };
  });
}

/** The block's `rowHeight` attr over the pane's doc's read. */
async function blockRowHeight(page: Page, blockId: string): Promise<string | null> {
  return page.evaluate(
    (id) =>
      ((window.__paneDocs!.a!.toJSON().blocks[id]?.attrs as Record<string, unknown> | undefined)?.rowHeight ?? null) as
        string | null,
    blockId
  );
}

/** The closed menu's content's detach (the exit's settle — the stale
 * toggle's race's window over the immediate's re-open's click). */
async function menuClosed(page: Page): Promise<void> {
  await page.locator("[data-slot='dropdown-menu-content']").first().waitFor({ state: "detached", timeout: 5000 });
}

test("the row-height's preset's stand (the picker's commit, the track's height, the text cell's clamp; the block's attr's parity)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", "db-rowheight-preset-" + Math.random().toString(36).slice(2, 8));

    // A fresh table (one text column + one long-text's row) over the pane's
    // bridge: the clamp's stand needs the overflow's text.
    const dbId = await a.evaluate(async () => {
      const bridge = window.__bridge!;
      const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
      const table = await bridge.createTable({ name: "Probe row" }, ctx());
      const tableId = table.result.id;
      const column = await bridge.createColumn(
        tableId,
        { column: { name: "Note", type: "text", position: 0, nullable: true } },
        ctx()
      );
      const colId = column.result.id;
      await bridge.batchRows(
        tableId,
        {
          ops: [
            {
              op: "create",
              row: { [colId]: "a long note that keeps going well past the column's width and the single line's stand" },
              beforeRowId: null,
            },
          ],
        },
        ctx()
      );
      const dbId = window.__paneDocs!.a!.insertBlock("database", { tableId, columnOrder: [colId] });
      return dbId;
    });

    const grid = a.locator("[data-slot='docblocks/database-table']");
    await expect(grid).toBeVisible(SETTLE);
    const trigger = a.locator("[data-slot='docblocks/database-row-height']");
    const option = (value: string) =>
      a.locator(`[data-slot='docblocks/database-row-height-option'][data-value='${value}']`);

    // The default's stand: the normal's preset's checked, the trigger's
    // mark's absent, the fixed track (the token's 32 px), the single line's
    // truncate (the clamp's absent's stand).
    await trigger.click();
    await expect(option("normal")).toHaveAttribute("data-state", "checked", SETTLE);
    await a.keyboard.press("Escape");
    await menuClosed(a);
    expect(await readRowHeight(a)).toEqual({ trackPx: 32, lineClamp: "none", active: null });

    // The medium's pick: the one view-attr's write (the block's attr), the
    // track's growth over the line-box's metric, the two lines' clamp, the
    // trigger's mark.
    await trigger.click();
    await option("medium").click();
    await menuClosed(a);
    await expect.poll(() => blockRowHeight(a, dbId), SETTLE).toBe("medium");
    const medium = await readRowHeight(a);
    expect(medium.trackPx).toBeGreaterThan(32);
    expect(medium.lineClamp).toBe("2");
    expect(medium.active).toBe("true");

    // The large's pick: the four lines' clamp over the taller's track.
    await trigger.click();
    await option("large").click();
    await menuClosed(a);
    await expect.poll(() => blockRowHeight(a, dbId), SETTLE).toBe("large");
    const large = await readRowHeight(a);
    expect(large.trackPx).toBeGreaterThan(medium.trackPx);
    expect(large.lineClamp).toBe("4");

    // The normal's return: the attr's commit over the fixed track's
    // restore (the mark's removal).
    await trigger.click();
    await option("normal").click();
    await menuClosed(a);
    await expect.poll(() => blockRowHeight(a, dbId), SETTLE).toBe("normal");
    expect(await readRowHeight(a)).toEqual({ trackPx: 32, lineClamp: "none", active: null });
  } finally {
    await context.close();
  }
});
