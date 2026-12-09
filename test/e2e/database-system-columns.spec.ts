// The system columns' stand (the consumer's id / created / updated
// contract): the columns keep the schema / stored order, stand shown and
// hidden over the table's state (the add-column menu's roles + the
// header's delete), the id in the monospace, the instants over the UI
// locale and the browser's time zone, and the cells selectable / copyable
// but never editable.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, expectStays, openPane } from "./helpers";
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

test("the system columns keep the schema order, render read-only (the id monospace, the instants localized), and copy", async ({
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

    // The columns' order: the consumer's schema order (the system columns
    // order like the plain ones).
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
    // The system's column stands no write over the window (a late write
    // lands after a single sample).
    await expectStays(async () => {
      expect(await rowState()).toEqual(beforeClear);
    });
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
    const systemMove = columnsContent.getByRole("button", { name: "Переместить ID" });
    await expect(systemMove).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("the system columns move, hide, and re-show as the table's state", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-system-order-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    // A fresh table with one user column: the wire carries no system role.
    const seeded = await a.evaluate(async () => {
      const bridge = window.__bridge!;
      const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
      const table = await bridge.createTable({ name: "System-order" }, ctx());
      const tableId = table.result.id;
      const name = await bridge.createColumn(
        tableId,
        { column: { name: "Name", type: "text", position: 0, nullable: true } },
        ctx()
      );
      await bridge.batchRows(
        tableId,
        { ops: [{ op: "create", row: { [name.result.id]: "one" }, beforeRowId: null }] },
        ctx()
      );
      const blockId = window.__paneDocs!.a!.insertBlock("database", { tableId });
      return { blockId, nameColumnId: name.result.id };
    });
    const grid = a.locator(`[data-block-id='${seeded.blockId}']`);
    const headerCells = grid.locator("[data-slot='docblocks/database-header-cell']");
    const headerOrder = () =>
      headerCells.evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-column-id") ?? ""));
    await expect(grid.locator("[data-slot='docblocks/database-grid']")).toBeVisible(SETTLE);
    await expect(headerCells).toHaveCount(1, SETTLE);

    // The "+" offers the roles the wire does not carry; the pick shows the
    // role at once (no create form) at the order's tail.
    const addTrigger = grid.locator("[data-slot='docblocks/database-add-column-trigger']");
    await addTrigger.click();
    await expect(a.locator("[data-system-role='id']")).toBeVisible(SETTLE);
    await a.locator("[data-system-role='id']").click();
    await expect(headerCells).toHaveCount(2, SETTLE);
    await expect(grid.locator("[data-slot='docblocks/database-header-name']")).toHaveText(["Name", "ID"], SETTLE);
    const idColumnId = (await headerOrder())[1]!;

    // The system column moves in the manager like a plain one (the
    // keyboard's move stands the ordered view attr).
    await grid.locator("[data-slot='docblocks/database-columns']").click();
    const columnsContent = a.locator("[data-slot='docblocks/database-columns-content']");
    await expect(columnsContent).toBeVisible(SETTLE);
    const grip = columnsContent.locator(`[data-slot='docblocks/database-column-move'][data-column-id='${idColumnId}']`);
    await expect(grip).toBeEnabled();
    await grip.focus();
    await a.keyboard.press("ArrowUp");
    await expect.poll(headerOrder, SETTLE).toEqual([idColumnId, seeded.nameColumnId]);
    await a.keyboard.press("Escape");

    // The header's delete stands the consumer's hide: the role leaves the
    // grid and returns to the "+" menu.
    await grid
      .locator(
        `[data-slot='docblocks/database-header-cell'][data-column-id='${idColumnId}'] [data-slot='docblocks/database-column-menu']`
      )
      .click();
    await a.getByRole("menuitem", { name: "Delete column" }).click();
    await expect(headerCells).toHaveCount(1, SETTLE);
    await expect.poll(headerOrder, SETTLE).toEqual([seeded.nameColumnId]);
    await addTrigger.click();
    await expect(a.locator("[data-system-role='id']")).toBeVisible(SETTLE);
  } finally {
    await context.close();
  }
});
