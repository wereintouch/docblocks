// The stale view's cold open: a column deleted by the consumer (its admin
// tools / a direct bridge call) leaves the block's filter / sort over an
// unknown column. The first read rejects, the client reads the schema,
// drops the missing columns (the filter's conditions and the sort keys),
// retries the read, heals the block's attrs, and renders the table — never
// the broken card.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/** Seeds the table (Title / Count + two rows) and returns the ids. */
async function seedTable(page: Page, name: string) {
  return page.evaluate(async (tableName) => {
    const bridge = window.__bridge!;
    const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
    const table = await bridge.createTable({ name: tableName }, ctx());
    const tableId = table.result.id;
    const title = await bridge.createColumn(
      tableId,
      { column: { name: "Title", type: "text", position: 0, nullable: true } },
      ctx()
    );
    const count = await bridge.createColumn(
      tableId,
      { column: { name: "Count", type: "integer", position: 1, nullable: true } },
      ctx()
    );
    await bridge.batchRows(
      tableId,
      {
        ops: [
          { op: "create", row: { [title.result.id]: "alpha", [count.result.id]: 1 }, beforeRowId: null },
          { op: "create", row: { [title.result.id]: "beta", [count.result.id]: 2 }, beforeRowId: null },
        ],
      },
      ctx()
    );
    // The consumer's own delete (outside the grid's UI): the schema loses
    // the column, the block's view still references it.
    await bridge.deleteColumn(tableId, count.result.id, ctx());
    return { tableId, titleId: title.result.id, countId: count.result.id };
  }, name);
}

test("a block whose filter and sort reference a deleted column heals on the cold open", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-stale-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    const seeded = await seedTable(a, "Stale view");
    const blockId = (await a.evaluate(
      ({ tableId, countId }) =>
        window.__paneDocs!.a!.insertBlock("database", {
          tableId,
          filter: {
            logic: "and",
            conditions: [
              { columnId: countId, op: "is", value: 2 },
              { columnId: "c-unknown-1", op: "is", value: "x" },
            ],
          },
          sort: [{ columnId: countId, direction: "desc" }],
        }),
      seeded
    ))!;

    // The grid renders (never the broken card) over the repaired view.
    const grid = a.locator(`[data-block-id='${blockId}']`);
    await expect(grid.locator("[data-slot='docblocks/database-grid']")).toBeVisible(SETTLE);
    await expect(grid.locator("[data-slot='docblocks/database-broken']")).toHaveCount(0);
    await expect
      .poll(
        () =>
          grid.locator(`[data-slot='docblocks/database-cell'][data-column-id='${seeded.titleId}']`).allTextContents(),
        SETTLE
      )
      .toEqual(["alpha", "beta"]);

    // The block's attrs heal: the dead columns' condition and the sort key
    // drop; nothing references the deleted / unknown ids.
    await expect
      .poll(
        () =>
          a.evaluate((id) => {
            const block = window.__paneDocs!.a!.toJSON().blocks[id];
            return block?.type === "database" ? block.attrs : null;
          }, blockId),
        SETTLE
      )
      .toMatchObject({
        filter: { logic: "and", conditions: [] },
        sort: [],
      });
    const attrs = await a.evaluate((id) => {
      const block = window.__paneDocs!.a!.toJSON().blocks[id];
      return block?.type === "database"
        ? JSON.stringify(block.attrs?.filter ?? {}) + JSON.stringify(block.attrs?.sort ?? [])
        : "";
    }, blockId);
    expect(attrs).not.toContain(seeded.countId);

    // The filter's popover stands the empty builder (the dead conditions
    // never reach the UI).
    await grid.locator("[data-slot='docblocks/database-filter']").click();
    const popover = a.locator("[data-slot='popover-content']", {
      has: a.locator("[data-slot='docblocks/filter-builder']"),
    });
    await expect(popover).toBeVisible(SETTLE);
    await expect(popover.locator("[data-slot='docblocks/filter-condition']")).toHaveCount(0);
  } finally {
    await context.close();
  }
});
