// The grid's Shift+Enter's row insert: the single selected cell's stand
// (the no-selection's / the rectangle's stand is the no-op), the row's
// seat right under the selected row (the default sort's position — the
// visible successor's seat), the selection's re-seat in the same column
// of the new row, and the grid's own undo / redo's position's parity.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/** The bridge's table's row count (the wire's read). */
async function rowCountOf(page: Page, tableId: string): Promise<number> {
  return page.evaluate(async (id) => {
    const page_ = await window.__bridge!.snapshotTable(id, {});
    return page_.page.rows.length;
  }, tableId);
}

/** The bridge's row's first-cell's value (the wire's read). */
async function rowValueOf(page: Page, tableId: string, columnId: string, rowIndex: number): Promise<unknown> {
  return page.evaluate(
    async ({ tableId, columnId, rowIndex }) => {
      const page_ = await window.__bridge!.snapshotTable(tableId, {});
      return page_.page.rows[rowIndex]?.cells[columnId] ?? null;
    },
    { tableId, columnId, rowIndex }
  );
}

test("the Shift+Enter's row insert (the seat, the re-seat, the no-selection's no-op, the undo / redo's parity)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", "db-shift-enter-" + Math.random().toString(36).slice(2, 8));

    // A fresh table: one text column + three rows over the pane's bridge.
    const { tableId, colId } = await a.evaluate(async () => {
      const bridge = window.__bridge!;
      const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
      const table = await bridge.createTable({ name: "Shift enter" }, ctx());
      const tableId = table.result.id;
      const column = await bridge.createColumn(
        tableId,
        { column: { name: "Name", type: "text", position: 0, nullable: true } },
        ctx()
      );
      const colId = column.result.id;
      await bridge.batchRows(
        tableId,
        {
          ops: [1, 2, 3].map((value) => ({ op: "create", row: { [colId]: `R${value}` }, beforeRowId: null })),
        },
        ctx()
      );
      return { tableId, colId };
    });
    await a.evaluate((tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }), tableId);
    await expect(a.locator("[data-slot='docblocks/database-grid']")).toHaveCount(1, SETTLE);

    const cell = (row: number) =>
      a.locator(`[data-slot='docblocks/database-cell'][data-column-id='${colId}'][data-row='${row}']`);

    // The no-selection's stand: the focus over the grid's root stands the
    // no-op (the selection's frame's absence).
    await a.evaluate(() =>
      (document.querySelector("[data-slot='docblocks/database-table']") as HTMLElement | null)?.focus()
    );
    await a.keyboard.press("Shift+Enter");
    expect(await rowCountOf(a, tableId)).toBe(3);

    // The single cell's press's stand: the row's insert right under the
    // selected row (the successor's seat), the empty's row's value, and the
    // selection's re-seat in the same column of the new row.
    await cell(1).click();
    await expect(cell(1)).toHaveAttribute("data-selected", "true", SETTLE);
    await a.keyboard.press("Shift+Enter");
    await expect(async () => (await rowCountOf(a, tableId)) === 4).toPass(SETTLE);
    expect(await rowValueOf(a, tableId, colId, 0)).toBe("R1");
    expect(await rowValueOf(a, tableId, colId, 1)).toBe("R2");
    expect(await rowValueOf(a, tableId, colId, 2)).toBe(null);
    expect(await rowValueOf(a, tableId, colId, 3)).toBe("R3");
    expect(await cell(2).getAttribute("data-selected")).toBe("true");
    expect(await cell(3).getAttribute("data-selected")).toBe(null);

    // The grid's own undo (the bridge's operations — the doc's undo's
    // absent's stand) stands the row's removal; the redo stands the
    // position's restore.
    const undo = a.locator("[data-slot='docblocks/database-undo']");
    await expect(undo).toBeEnabled(SETTLE);
    await undo.click();
    await expect(async () => (await rowCountOf(a, tableId)) === 3).toPass(SETTLE);
    expect(await rowValueOf(a, tableId, colId, 2)).toBe("R3");

    const redo = a.locator("[data-slot='docblocks/database-redo']");
    await expect(redo).toBeEnabled(SETTLE);
    await redo.click();
    await expect(async () => (await rowCountOf(a, tableId)) === 4).toPass(SETTLE);
    expect(await rowValueOf(a, tableId, colId, 2)).toBe(null);
    expect(await rowValueOf(a, tableId, colId, 3)).toBe("R3");
  } finally {
    await context.close();
  }
});
