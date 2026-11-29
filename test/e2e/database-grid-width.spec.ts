// The grid's width layout: a column without the committed width stands the
// fixed default track (the content width is the tracks' sum — a wider table
// scrolls horizontally, a narrower one never stretches), and the trailing
// rails (the rows' menu / the header's add-column) stay pinned at the
// scroller's right edge while the columns scroll under them.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/** Seeds a table with `count` text columns + one row per label and returns
 *  the table id. */
async function seedTable(page: Page, name: string, count: number, rows: string[]): Promise<string> {
  return page.evaluate(
    async ({ tableName, columnCount, labels }) => {
      const bridge = window.__bridge!;
      const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
      const table = await bridge.createTable({ name: tableName }, ctx());
      const tableId = table.result.id;
      const columnIds: string[] = [];
      for (let index = 0; index < columnCount; index += 1) {
        const column = await bridge.createColumn(
          tableId,
          { column: { name: `C${index + 1}`, type: "text", position: index, nullable: true } },
          ctx()
        );
        columnIds.push(column.result.id);
      }
      await bridge.batchRows(
        tableId,
        {
          ops: labels.map((label) => ({
            op: "create" as const,
            row: { [columnIds[0]!]: label },
            beforeRowId: null,
          })),
        },
        ctx()
      );
      return tableId;
    },
    { tableName: name, columnCount: count, labels: rows }
  );
}

test("the columns stand the fixed default track; a wider table scrolls with the rails pinned right", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  // The narrow viewport stands the table wider than the pane (the scroll's
  // stand).
  const a = await context.newPage();
  await a.setViewportSize({ width: 1280, height: 900 });
  try {
    await openPane(a, "a", `db-width-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    const tableId = await seedTable(a, "Wide", 6, ["one", "two"]);
    const blockId = (await a.evaluate(
      (id) => window.__paneDocs!.a!.insertBlock("database", { tableId: id }),
      tableId
    ))!;
    const grid = a.locator(`[data-block-id='${blockId}'] [data-slot='docblocks/database-table']`);
    const scroller = a.locator(`[data-block-id='${blockId}'] [data-slot='docblocks/database-grid']`);
    await expect(scroller).toBeVisible(SETTLE);

    // The fixed default track per column (160 px) + the trailing rail.
    const tracks = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns);
    expect(tracks).toBe(`${Array(6).fill("160px").join(" ")} 40px`);
    // The table is wider than the scroller: the columns are not cut — the
    // scroller owns the horizontal scroll.
    const metrics = await scroller.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth + 20);

    // Scrolled to the right edge: the row menu / the add-column rail stay
    // pinned at the scroller's right edge, the columns scroll under them.
    await scroller.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft), SETTLE).toBeGreaterThan(0);
    const scrollerBox = (await scroller.boundingBox())!;
    const menuBox = (await a
      .locator(`[data-block-id='${blockId}'] [data-slot='docblocks/database-row-menu']`)
      .first()
      .boundingBox())!;
    const addBox = (await a
      .locator(`[data-block-id='${blockId}'] [data-slot='docblocks/database-add-column']`)
      .boundingBox())!;
    expect(Math.abs(menuBox.x + menuBox.width - (scrollerBox.x + scrollerBox.width))).toBeLessThan(2);
    expect(Math.abs(addBox.x + addBox.width - (scrollerBox.x + scrollerBox.width))).toBeLessThan(2);
    // The rail hides the scrolled content under it: the fill is opaque.
    const menuBg = await a
      .locator(`[data-block-id='${blockId}'] [data-slot='docblocks/database-row-menu']`)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(menuBg).not.toBe("rgba(0, 0, 0, 0)");
  } finally {
    await context.close();
  }
});

test("a narrow table keeps the fixed tracks (no stretch to the container)", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  await a.setViewportSize({ width: 1280, height: 900 });
  try {
    await openPane(a, "a", `db-width-narrow-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    const tableId = await seedTable(a, "Narrow", 2, ["one"]);
    const blockId = (await a.evaluate(
      (id) => window.__paneDocs!.a!.insertBlock("database", { tableId: id }),
      tableId
    ))!;
    const grid = a.locator(`[data-block-id='${blockId}'] [data-slot='docblocks/database-table']`);
    const scroller = a.locator(`[data-block-id='${blockId}'] [data-slot='docblocks/database-grid']`);
    await expect(scroller).toBeVisible(SETTLE);
    // The content width = the tracks' sum (2 × 160 + the rail) — narrower
    // than the scroller and never stretched over it.
    const gridBox = (await grid.boundingBox())!;
    expect(gridBox.width).toBeLessThan(400);
    const metrics = await scroller.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  } finally {
    await context.close();
  }
});
