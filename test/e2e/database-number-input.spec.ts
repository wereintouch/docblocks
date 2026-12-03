// The number cell's typed filter over a real engine: the character the
// column rejects never enters (the value and the commit stand), the
// fraction past the decimals' cap cuts, and a valid decimal commits as
// before.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/** The demo table (the playground's seed — found by the name, not the
 *  position: the enum's system table stands first). */
async function demoTable(page: Page): Promise<{ id: string; name: string }> {
  let result: { id: string; name: string } | null = null;
  await expect
    .poll(async () => {
      result = await page.evaluate(async () => {
        if (window.__bridge === undefined) return null;
        const tables = await window.__bridge.listTables();
        return tables.find((table) => table.name === "Demo") ?? null;
      });
      return result;
    }, SETTLE)
    .not.toBeNull();
  return result!;
}

/** The demo table's column ids by their schema names. */
async function demoColumns<K extends string>(
  page: Page,
  tableId: string,
  names: readonly K[]
): Promise<Record<K, string>> {
  const ids = await page.evaluate(
    async ({ tableId, names }) => {
      const description = await window.__bridge!.describeTable(tableId);
      return Object.fromEntries(
        names.map((name) => [name, description.columns.find((column) => column.name === name)?.id ?? null])
      );
    },
    { tableId, names: [...names] }
  );
  const out = {} as Record<K, string>;
  for (const name of names) {
    const id = ids[name];
    if (id === null || id === undefined) throw new Error(`the demo table stands no "${name}" column`);
    out[name] = id;
  }
  return out;
}

/** The demo table's two-decimal column (the cap's pin), created over the
 *  pane's bridge before the grid's block stands. */
async function createDecimalColumn(page: Page, tableId: string): Promise<string> {
  return page.evaluate(async (tableId) => {
    const result = await window.__bridge!.createColumn(
      tableId,
      {
        column: {
          name: "Amount",
          type: "numeric",
          position: 4,
          nullable: true,
          numberDisplay: { decimals: 2 },
        },
      },
      { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() }
    );
    return result.result.id;
  }, tableId);
}

/** The first row's cell value over the pane's bridge. */
async function cellValue(page: Page, tableId: string, columnId: string): Promise<unknown> {
  return page.evaluate(
    async ({ tableId, columnId }) => {
      const snapshot = await window.__bridge!.snapshotTable(tableId, {});
      return snapshot.page.rows[0]?.cells[columnId] ?? null;
    },
    { tableId, columnId }
  );
}

/** The pane's grid over the demo table, ready for the cell's presses. */
async function openGrid(page: Page): Promise<{ tableId: string; count: string; amount: string }> {
  const demo = await demoTable(page);
  const amount = await createDecimalColumn(page, demo.id);
  const { Count } = await demoColumns(page, demo.id, ["Count"]);
  await page.evaluate((tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }), demo.id);
  await expect(page.locator("[data-slot='docblocks/database-grid']")).toHaveCount(1, SETTLE);
  return { tableId: demo.id, count: Count, amount };
}

const cellOf = (page: Page, columnId: string) =>
  page.locator(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`).first();

test("the integer cell: the exponent never enters, the value and its commit stand", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-num-int-${Math.random().toString(36).slice(2, 8)}`);
    const { tableId, count } = await openGrid(a);
    const cell = cellOf(a, count);
    await expect(cell).toHaveText("1", SETTLE);
    await cell.dblclick();
    const input = cell.locator("[data-slot='docblocks/database-cell-input']");
    await expect(input).toHaveValue("1", SETTLE);

    // The select-all + the typed replacement with the rejected exponent:
    // the digits stand, the "e" never enters (the input's value — and the
    // caret — stay), and the commit keeps the typed integer.
    await input.press("Control+a");
    await a.keyboard.type("33e");
    await expect(input).toHaveValue("33");
    await a.keyboard.press("Enter");
    await expect.poll(async () => cellValue(a, tableId, count), SETTLE).toBe(33);
    await expect(cell).toHaveText("33", SETTLE);

    // The letters / the plus stand the same filter.
    await cell.dblclick();
    const again = cell.locator("[data-slot='docblocks/database-cell-input']");
    await expect(again).toHaveValue("33", SETTLE);
    await again.press("Control+a");
    await a.keyboard.type("+7");
    await expect(again).toHaveValue("7");
    await a.keyboard.press("Escape");
    await expect.poll(async () => cellValue(a, tableId, count), SETTLE).toBe(33);
  } finally {
    await context.close();
  }
});

test("a mid-value minus never enters: the value and the caret stand, the head minus stands", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-num-minus-${Math.random().toString(36).slice(2, 8)}`);
    const { tableId, count } = await openGrid(a);
    const cell = cellOf(a, count);
    await expect(cell).toHaveText("1", SETTLE);
    await cell.dblclick();
    const input = cell.locator("[data-slot='docblocks/database-cell-input']");
    await expect(input).toBeVisible(SETTLE);
    await input.press("Control+a");
    await a.keyboard.type("123");
    await expect(input).toHaveValue("123");

    // The mid-value minus never enters (the caret's stand — the value and
    // the caret stand put, no field's blanking over the restore).
    await a.keyboard.press("ArrowLeft");
    await a.keyboard.press("-");
    await expect(input).toHaveValue("123");

    // The head minus stands (the select-all's replace + the typed digits).
    await a.keyboard.press("Control+a");
    await a.keyboard.type("-5");
    await expect(input).toHaveValue("-5");
    await a.keyboard.press("Enter");
    await expect.poll(async () => cellValue(a, tableId, count), SETTLE).toBe(-5);
    await expect(cell).toHaveText("-5", SETTLE);
  } finally {
    await context.close();
  }
});

test("the decimal cell: the fraction past the cap cuts, and a valid decimal commits as before", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-num-dec-${Math.random().toString(36).slice(2, 8)}`);
    const { tableId, amount } = await openGrid(a);
    const cell = cellOf(a, amount);
    await expect(cell).toHaveCount(1, SETTLE);

    await cell.dblclick();
    const input = cell.locator("[data-slot='docblocks/database-cell-input']");
    await expect(input).toBeVisible(SETTLE);
    // The third fraction digit never lands (the cap is 2).
    await a.keyboard.type("1.234");
    await expect(input).toHaveValue("1.23");
    await a.keyboard.press("Enter");
    await expect.poll(async () => cellValue(a, tableId, amount), SETTLE).toBe(1.23);

    // The plain decimal stands the input's own step (the second dot never
    // enters, the value commits as typed).
    await cell.dblclick();
    const next = cell.locator("[data-slot='docblocks/database-cell-input']");
    await expect(next).toHaveValue("1.23", SETTLE);
    await next.press("Control+a");
    await a.keyboard.type("33.5");
    await expect(next).toHaveValue("33.5");
    await a.keyboard.press("Enter");
    await expect.poll(async () => cellValue(a, tableId, amount), SETTLE).toBe(33.5);
  } finally {
    await context.close();
  }
});
