import { type Page, expect, test } from "@playwright/test";

import { RELAY, SETTLE, editorContext, expectStays, openPane } from "./helpers";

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

test("creates and edits a read-only formula and removes its error filter only on a result type change", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await a.addInitScript(() => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (key === "docblocks-playground-bridge-v2") document.documentElement.dataset.persistentRead = "true";
        return get.call(this, key);
      };
    });
    const room = `db-formula-${crypto.randomUUID()}`;
    await openPane(a, "a", room, { url: `/?client=a&syncUrl=${RELAY}/${room}&formulas=1` });
    const demo = await bridgeDemoTable(a);
    const blockId = await a.evaluate((tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }), demo.id);
    const readFilter = () => a.evaluate((id) => window.__paneDocs!.a!.getBlock(id)?.attrs?.filter, blockId);
    const grid = a.locator("[data-slot='docblocks/database-grid']").first();
    await grid.waitFor({ timeout: 30_000 });
    expect(await a.evaluate(() => document.documentElement.dataset.persistentRead)).toBeUndefined();

    await expect(a.locator("[data-slot='docblocks/database-formula']")).toHaveCount(0);
    await grid.locator("[data-slot='docblocks/database-add-column-trigger']").click();
    await a.getByRole("menuitem", { name: "Formula", exact: true }).click();
    const editFormula = async () => {
      const header = grid.locator("[data-slot='docblocks/database-header-cell']").filter({ hasText: "Twice" });
      await expect(header.locator("[data-slot='docblocks/database-formula-icon']")).toBeVisible();
      await header.locator("[data-slot='docblocks/database-column-menu']").click();
      await a.locator("[data-slot='docblocks/database-column-edit-formula']").click();
    };
    const editor = a.locator("[data-slot='docblocks/database-formula-editor']");
    await expect(editor).toBeVisible(SETTLE);

    // The create's mode: the name's draft + the expression's text (the
    // field's references over the column's names). The row with the
    // Count 2 stands the division's error; the others stand the doubled's
    // values.
    await editor.locator("[data-slot='docblocks/database-formula-name']").fill("Twice");
    const draft = editor.locator("[data-slot='docblocks/database-formula-expression']");
    const popup = a.getByRole("listbox");
    await draft.fill("gt");
    await expect(popup).toBeInViewport();
    await draft.press("ArrowDown");
    await expect(popup.getByRole("option", { selected: true })).toContainText("gte()");
    await draft.press("ArrowUp");
    await expect(popup.getByRole("option", { selected: true })).toContainText("gt()");
    await draft.fill("mu");
    await expect(popup).toBeInViewport();
    await expect(popup.getByRole("option").first()).toContainText("mul()");
    await draft.press("Tab");
    await expect(draft).toHaveValue("mul()");
    await expect.poll(() => draft.evaluate((el) => (el as HTMLTextAreaElement).selectionStart)).toBe(4);
    await draft.pressSequentially("Cou");
    await expect(popup.getByRole("option").first()).toContainText("Count");
    await draft.press("Enter");
    await expect(draft).toHaveValue("mul(`Count`)");
    await draft.pressSequentially(", 2");
    await expect(draft).toHaveValue("mul(`Count`, 2)");
    await expect(popup).toBeHidden();
    await expect(editor.locator("[data-slot='docblocks/database-formula-preview-row']")).toHaveText(
      ["2", "4", "6"],
      SETTLE
    );
    await expect(editor.locator("[data-slot='docblocks/database-formula-preview']")).toContainText("Up to 10 rows");
    await editor
      .locator("[data-slot='docblocks/database-formula-expression']")
      .fill("if(eq(Count, 2), div(Count, 0), mul(Count, 2))");
    // The preview's settle: the result's type's note + the sample's stand.
    await expect(editor.locator("[data-slot='docblocks/database-formula-preview']")).toContainText("numeric", SETTLE);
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
    await expectStays(async () => expect(grid.locator("[data-slot='docblocks/database-cell-input']")).toHaveCount(0));

    // The bridge's stand: the wire's cell (the value or the null) + the
    // cellErrors' entry distinguishes the error from the empty.
    const wire = await a.evaluate(async (tableId) => {
      const handle = await window.__bridge!.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
      const snapshot = await handle.snapshotTable(tableId, {});
      const column = snapshot.columns.find((entry) => entry.name === "Twice");
      if (column === undefined) return null;
      return {
        rowIds: snapshot.page.rows.map((row) => row.id),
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
    await a.locator("[data-slot='docblocks/filter-operator-option'][data-operator='formula_error']").click();
    await a.locator("[data-slot='docblocks/filter-apply']").click();
    // The filtered page stands the errored row only (the other's rows
    // stand filtered out).
    await expect(grid.locator("[data-slot='docblocks/database-row-menu']")).toHaveCount(1);
    const appliedFilter = await readFilter();
    expect(appliedFilter).toMatchObject({ conditions: [{ op: "formula_error" }] });
    await expect(computedCells.first()).toHaveAttribute("data-row-id", wire!.rowIds[1]!);
    await expect(computedCells.first()).toHaveAttribute("data-cell-error", "division_by_zero");

    // Replacing a formula of the same type keeps the filter and the original column.
    const expression = editor.locator("[data-slot='docblocks/database-formula-expression']");
    const save = editor.locator("button", { hasText: /Save|Сохранить/ });
    await editFormula();
    await expect(expression).toHaveValue("if(eq(`Count`, 2), div(`Count`, 0), mul(`Count`, 2))");
    await expression.fill("div(1, sub(Count, 3))");
    await save.click();
    await expect(editor).toBeHidden(SETTLE);
    await expect(computedCells).toHaveCount(1);
    await expect(computedCells.first()).toHaveAttribute("data-row-id", wire!.rowIds[2]!);
    await expect(computedCells.first()).toHaveAttribute("data-cell-error", "division_by_zero");
    expect(await readFilter()).toEqual(appliedFilter);

    // A type change warns before commit and removes the obsolete condition from this view.
    await editFormula();
    await expression.fill("eq(Count, 1)");
    await expect(editor.locator("[data-slot='docblocks/database-formula-type-warning']")).toBeVisible();
    await save.click();
    await expect(editor).toBeHidden(SETTLE);
    await expect(computedCells).toHaveCount(3, SETTLE);
    expect(await readFilter()).toEqual({ logic: "and", conditions: [] });
    const columns = await a.evaluate(async (tableId) => {
      const handle = await window.__bridge!.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
      return (await handle.describeTable(tableId)).columns;
    }, demo.id);
    expect(columns.filter((column) => column.formula !== undefined)).toMatchObject([
      { name: "Twice", type: "boolean" },
    ]);
    const undo = a.locator("[data-slot='docblocks/database-undo']");
    const redo = a.locator("[data-slot='docblocks/database-redo']");
    await undo.click();
    await expect.poll(readFilter).toEqual(appliedFilter);
    await expect(computedCells).toHaveCount(1);
    await expect(computedCells.first()).toHaveAttribute("data-row-id", wire!.rowIds[2]!);
    await undo.click();
    await expect(computedCells.first()).toHaveAttribute("data-row-id", wire!.rowIds[1]!);
    await redo.click();
    await expect(computedCells.first()).toHaveAttribute("data-row-id", wire!.rowIds[2]!);
    await redo.click();
    await expect.poll(readFilter).toEqual({ logic: "and", conditions: [] });
    await expect(computedCells).toHaveCount(3);
  } finally {
    await context.close();
  }
});
