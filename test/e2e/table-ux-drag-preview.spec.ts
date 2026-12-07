// The mid-drag preview's card keeps the cell's boundary (the inset outline
// resolves over the drag shadow; the dragged chip follows the pointer with
// no left/top transition).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";
import { colChipSel, seedHover } from "./helpers/table-hover";

// The two-pane's settle stands the default 30s budget at its edge (the 15s
// SETTLE's panes + the page loads): the raised budget keeps the timeout
// class out of the loaded machine's flake zone (a true stall stays visible).
test.setTimeout(45_000);

interface SeedColors {
  row?: number;
  rowColor?: string;
  col?: number;
  colColor?: string;
}

/** Seed one table in the pane's doc (the grid's cells — a non-empty cell stands one paragraph with the text — the optional widths and the row/column colors) and return the table's id. */
async function seedTable(
  page: Page,
  client: "a" | "b",
  grid: string[][],
  widths?: number[],
  colors?: SeedColors
): Promise<string> {
  return page.evaluate(
    ({ c, grid, widths, colors }) => {
      const doc = window.__paneDocs?.[c];
      if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
      const cols = grid[0]?.length ?? 0;
      let tableId = "";
      doc.transact(() => {
        tableId = doc.insertBlock("table", { cols, ...(widths !== undefined ? { columnWidths: widths } : {}) });
        for (let ri = 0; ri < grid.length; ri++) {
          const rowId = doc.insertBlock("table-row", undefined, { parent: tableId });
          const row = grid[ri]!;
          for (let ci = 0; ci < row.length; ci++) {
            const cellId = doc.insertBlock("table-cell", undefined, { parent: rowId });
            if (colors?.row === ri && colors.rowColor !== undefined) {
              doc.updateBlock(cellId, { rowColor: colors.rowColor });
            }
            if (colors?.col === ci && colors.colColor !== undefined) {
              doc.updateBlock(cellId, { columnColor: colors.colColor });
            }
            const text = row[ci]!;
            if (text !== "") {
              const p = doc.insertBlock("paragraph", undefined, { parent: cellId });
              doc.insertText(p, 0, text);
            }
          }
        }
      });
      return tableId;
    },
    { c: client, grid, widths, colors }
  );
}

const colHandle = (page: Page, index: number) =>
  page.locator(`[data-slot="docblocks/table-col-handle"][data-index="${index}"]`);

test("the mid-drag preview's card keeps the cell's boundary (the inset outline resolves over the drag shadow)", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "table-drag-boundary");
  try {
    await seedTable(
      a,
      "a",
      [
        ["a1", "a2", "a3"],
        ["b1", "b2", "b3"],
      ],
      [120, 140, 90]
    );
    // Drag the column 0 handle mid-drag (no release): the dragged cell's
    // card keeps a thin inset outline (the collapsed borders do not travel
    // over the transform) resolved over the drag's elevation, and the
    // dragged chip follows the pointer with no left/top transition.
    await seedHover(a, 0, colChipSel(0));
    const handleBox = await colHandle(a, 0).boundingBox();
    if (handleBox === null) throw new Error("the column handle has no box");
    const from = { x: handleBox.x + handleBox.width / 2, y: handleBox.y + handleBox.height / 2 };
    await a.mouse.move(from.x, from.y);
    await a.mouse.down();
    await a.mouse.move(from.x + 80, from.y, { steps: 6 });
    // The in-flight drag's preview: the same stands are polled over the
    // hold (the gesture stays pressed and still over the sample — no
    // release, and the state is polled instead of wall-clock waited).
    await expect
      .poll(async () => {
        const stands = await a.evaluate(() => {
          const cell = document.querySelector<HTMLTableCellElement>("td[data-block-id]");
          const chip = document.querySelector<HTMLElement>(`[data-slot="docblocks/table-col-handle"][data-index="0"]`);
          if (cell === null || chip === null) return null;
          return { shadow: getComputedStyle(cell).boxShadow, chipTransition: chip.style.transition };
        });
        if (stands === null) return null;
        return {
          insetOutline: stands.shadow.includes("inset") && stands.shadow !== "none",
          chipTransitionCleared: stands.chipTransition === "",
        };
      }, SETTLE)
      .toEqual({ insetOutline: true, chipTransitionCleared: true });
    await a.mouse.up();
  } finally {
    await close();
  }
});
