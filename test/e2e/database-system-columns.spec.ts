// The system columns' stand (the consumer's id / created / updated
// contract): the columns pinned last, the id in the monospace, the instants
// over the UI locale and the browser's time zone, and the cells selectable /
// copyable but never editable.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";
import { grantClipboardPermissions, interceptClipboardWrites } from "./helpers/clipboard";

/** The seeded audit demo table (the user's Name column + the three system
 *  columns). Polls until the async seed settles. */
async function bridgeAuditTable(page: Page): Promise<{ id: string }> {
  let result: { id: string } | null = null;
  await expect
    .poll(async () => {
      result = await page.evaluate(async () => {
        if (window.__bridge === undefined) return null;
        const tables = await window.__bridge.listTables();
        return tables.find((table) => table.name === "Audit-demo") ?? null;
      });
      return result;
    }, SETTLE)
    .not.toBeNull();
  return result!;
}

test("the system columns pin last, render read-only (the id monospace, the instants localized), and copy", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  await grantClipboardPermissions(context);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-system-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    await interceptClipboardWrites(a);
    const audit = await bridgeAuditTable(a);
    const blockId = (await a.evaluate(
      (tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }),
      audit.id
    ))!;
    const ids = await a.evaluate(async (tableId) => {
      const schema = await window.__bridge!.describeTable(tableId);
      const byName = (name: string) => schema.columns.find((column) => column.name === name)?.id ?? "";
      return { name: byName("Name"), id: byName("ID"), created: byName("Created"), updated: byName("Updated") };
    }, audit.id);
    const grid = a.locator(`[data-block-id='${blockId}']`);
    await expect(grid.locator("[data-slot='docblocks/database-grid']")).toBeVisible(SETTLE);

    // The columns' order: the consumer's system columns stand last.
    await expect
      .poll(
        () =>
          grid
            .locator("[data-slot='docblocks/database-header-cell']")
            .evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-column-id"))),
        SETTLE
      )
      .toEqual([ids.name, ids.id, ids.created, ids.updated]);

    // The id's cells stand the row ids in the monospace (the token-driven
    // family), marked read-only.
    const idCells = grid.locator(`[data-slot='docblocks/database-cell'][data-column-id='${ids.id}']`);
    await expect(idCells).toHaveCount(2, SETTLE);
    const rowIds = await a.evaluate(async (tableId) => {
      const snapshot = await window.__bridge!.snapshotTable(tableId, {});
      return snapshot.page.rows.map((row) => row.id);
    }, audit.id);
    await expect(idCells).toHaveText(rowIds, SETTLE);
    await expect(idCells.first()).toHaveAttribute("data-readonly", "true");
    await expect(idCells.first()).toHaveAttribute("data-system", "id");
    const fontFamily = await idCells
      .first()
      .locator("[data-slot='docblocks/database-cell-display']")
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(fontFamily).toContain("mono");

    // The instants stand the localized date and time, not the raw ISO.
    const createdCells = grid.locator(`[data-slot='docblocks/database-cell'][data-column-id='${ids.created}']`);
    const createdText = (await createdCells.first().textContent()) ?? "";
    expect(createdText).not.toContain("T");
    expect(createdText).toMatch(/\d/);

    // The double click stands no edit session.
    await idCells.first().dblclick();
    await expect(grid.locator("[data-editing='true']")).toHaveCount(0);
    await expect(grid.locator("[data-slot='docblocks/database-cell-text-input']")).toHaveCount(0);

    // The selection + Delete stand no write: the row's system instants and
    // the stored cells stand unchanged (no cell is written into the system
    // column; the batch never fires).
    const rowState = () =>
      a.evaluate(async (tableId) => {
        const snapshot = await window.__bridge!.snapshotTable(tableId, {});
        const row = snapshot.page.rows[0];
        return row === undefined ? null : { createdAt: row.createdAt, updatedAt: row.updatedAt, cells: row.cells };
      }, audit.id);
    const beforeClear = await rowState();
    await idCells.first().click();
    await a.keyboard.press("Delete");
    await a.waitForTimeout(250);
    expect(await rowState()).toEqual(beforeClear);
    await expect(idCells).toHaveText(rowIds, SETTLE);

    // The copy stands the display text (the clipboard's TSV over the id).
    // The write's capture is the assertion's stand: the custom MIME's
    // ClipboardItem stands no OS clipboard's read in the headless chromium.
    await idCells.first().click();
    await a.keyboard.press("ControlOrMeta+c");
    await expect.poll(() => a.evaluate(() => window.__pbWrites?.at(-1)?.plain ?? ""), SETTLE).toContain(rowIds[0]!);
  } finally {
    await context.close();
  }
});

test("the system columns' labels follow the UI locale in the header and the column list", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-system-labels-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    const audit = await bridgeAuditTable(a);
    const blockId = (await a.evaluate(
      (tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }),
      audit.id
    ))!;
    const grid = a.locator(`[data-block-id='${blockId}']`);
    const headerNames = grid.locator("[data-slot='docblocks/database-header-name']");
    await expect(grid.locator("[data-slot='docblocks/database-grid']")).toBeVisible(SETTLE);
    await expect(headerNames).toHaveText(["Name", "ID", "Created", "Updated"], SETTLE);

    // The consumer's wire names stay the schema's identity; the labels
    // follow the UI locale.
    await a.evaluate(() => document.documentElement.setAttribute("lang", "ru"));
    await expect(headerNames).toHaveText(["Name", "ID", "Создано", "Обновлено"], SETTLE);

    // The column list stands the same labels (the visible text and the
    // grip's accessible name).
    await a.locator("[data-slot='docblocks/database-columns']").click();
    const columnsContent = a.locator("[data-slot='docblocks/database-columns-content']");
    await expect(columnsContent).toContainText("Создано", SETTLE);
    await expect(columnsContent).toContainText("Обновлено");
    const systemMove = columnsContent
      .locator("[data-slot='docblocks/database-column-move'][data-pinned='true']")
      .first();
    await expect(systemMove).toHaveAttribute("aria-label", "Переместить ID");
  } finally {
    await context.close();
  }
});
