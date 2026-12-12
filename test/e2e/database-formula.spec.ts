// The formula column's stand (the `formulaV1` extension over the
// reference bridge): the editor's popover (the create's commit over the
// bridge's saveFormula), the computed cell's display (the value's stand
// over the grid, the error's note over the errored cell), the computed
// cell's read-only gate, the wire's cellErrors' stand, and the
// formula_error's filter's match.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/**
 * The pane's default-bridge demo table (the playground seeds it per page at
 * module load — the name "Demo", 3 rows: the Counts 1 / 2 / 3). Polls until
 * the async seed settles and returns the table's ref.
 */
async function bridgeDemoTable(page: Page): Promise<{ id: string; name: string }> {
  let result: { id: string; name: string } | null = null;
  await expect
    .poll(async () => {
      result = await page.evaluate(async () => {
        if (window.__bridge === undefined) return null;
        const tables = await window.__bridge.listTables();
        // The seed creates the enum's system table before the Demo table
        // (it stands the catalog out), so the demo is found by name, not by
        // position.
        return tables.find((table) => table.name === "Demo") ?? null;
      });
      return result;
    }, SETTLE)
    .not.toBeNull();
  return result!;
}

test("the formula column stands the editor's create, the computed cell's display + read-only gate, and the formula_error's filter", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-formula-${Math.random().toString(36).slice(2, 8)}`);
    const demo = await bridgeDemoTable(a);
    await a.evaluate((tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }), demo.id);
    const grid = a.locator("[data-slot='docblocks/database-grid']").first();
    await grid.waitFor({ timeout: 30_000 });

    // The toolbar's formula's entry stands over the formulaV1's
    // capability (the reference bridge's advertised stand).
    const formulaButton = a.locator("[data-slot='docblocks/database-formula']");
    await expect(formulaButton).toBeVisible(SETTLE);
    await formulaButton.click();
    const editor = a.locator("[data-slot='docblocks/database-formula-editor']");
    await expect(editor).toBeVisible(SETTLE);

    // The create's mode: the name's draft + the expression's text (the
    // field's references over the column's names). The row with the
    // Count 2 stands the division's error; the others stand the doubled's
    // values.
    await editor.locator("[data-slot='docblocks/database-formula-name']").fill("Twice");
    await editor
      .locator("[data-slot='docblocks/database-formula-expression']")
      .fill("if(eq(Count, 2), div(Count, 0), mul(Count, 2))");
    // The preview's settle: the result's type's note + the sample's stand.
    await expect(editor.locator("[data-slot='docblocks/database-formula-preview']")).toContainText(
      "numeric",
      SETTLE
    );
    await editor.locator("button", { hasText: /Save|Сохранить/ }).click();
    await expect(editor).toBeHidden(SETTLE);

    // The save's settle: the computed column's cells over the grid — the
    // value's stand (the canonical's text), the error's note over the
    // errored cell (not the empty's stand).
    const computedCells = grid.locator("[data-slot='docblocks/database-cell'][data-computed='true']");
    await expect(computedCells.first()).toBeVisible(SETTLE);
    expect(await computedCells.count()).toBe(3);
    await expect(computedCells.nth(0)).toHaveText("2");
    await expect(computedCells.nth(2)).toHaveText("6");
    const errorCell = computedCells.nth(1);
    await expect(errorCell.locator("[data-slot='docblocks/database-cell-error']")).toBeVisible();
    await expect(errorCell).toHaveAttribute("data-cell-error", "division_by_zero");
    await expect(errorCell).toHaveAttribute("data-readonly", "true");

    // The read-only gate: the double press stands no edit's session (the
    // cell's input never stands over the computed column).
    await computedCells.nth(0).dblclick();
    await a.waitForTimeout(200);
    await expect(grid.locator("[data-slot='docblocks/database-cell-input']")).toHaveCount(0);

    // The bridge's stand: the wire's cell (the value or the null) + the
    // cellErrors' entry distinguishes the error from the empty.
    const wire = await a.evaluate(async (tableId) => {
      const snapshot = await window.__bridge!.snapshotTable(tableId, {});
      const column = snapshot.columns.find((entry) => entry.name === "Twice");
      if (column === undefined) return null;
      return {
        type: column.type,
        formula: column.formula !== undefined,
        cells: snapshot.page.rows.map((row) => row.cells[column.id] ?? null),
        errors: snapshot.page.rows.map((row) => row.cellErrors?.[column.id]?.code ?? null),
      };
    }, demo.id);
    expect(wire).not.toBeNull();
    expect(wire?.type).toBe("numeric");
    expect(wire?.formula).toBe(true);
    expect(wire?.cells).toEqual(["2", null, "6"]);
    expect(wire?.errors).toEqual([null, "division_by_zero", null]);

    // The filter's stand: the computed column's catalog declares the
    // formula_error's operator (the valueless's match over the errored's
    // cells only).
    await a.locator("[data-slot='docblocks/database-filter']").click();
    const popover = a.locator("[data-slot='popover-content']", {
      has: a.locator("[data-slot='docblocks/filter-builder']"),
    });
    await expect(popover).toBeVisible(SETTLE);
    await a.locator("[data-slot='docblocks/filter-add-condition']").first().click();
    const row = a.locator("[data-slot='docblocks/filter-condition']").first();
    await row.locator("[data-slot='docblocks/filter-column']").click();
    const columnOptions = a.locator("[data-slot='docblocks/filter-column-option']");
    await columnOptions.filter({ hasText: "Twice" }).last().click();
    await row.locator("[data-slot='docblocks/filter-operator']").click();
    await a
      .locator("[data-slot='docblocks/filter-operator-option'][data-operator='formula_error']")
      .click();
    await a.locator("[data-slot='docblocks/filter-apply']").click();
    // The filtered page stands the errored row only (the other's rows
    // stand filtered out).
    const rowCount = await grid.locator("[data-slot='docblocks/database-row-menu']").count();
    expect(rowCount).toBe(1);
    const remaining = grid.locator("[data-slot='docblocks/database-cell'][data-computed='true']");
    await expect(remaining.first()).toHaveAttribute("data-cell-error", "division_by_zero");
  } finally {
    await context.close();
  }
});
