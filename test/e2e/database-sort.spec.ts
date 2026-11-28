// The sort view state's stand: the toolbar's sort control, the keys' draft
// (the column pick / the direction / the grip's reorder), and the applied
// order over the server's query (the first key is the primary one).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/**
 * The pane's default-bridge demo table (name "Demo": Title / Count / Done /
 * Status, 3 rows). Polls until the async seed settles.
 */
async function bridgeDemoTable(page: Page): Promise<{ id: string; name: string }> {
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

test("the sort control stands the keys' draft, the multi-key priority, and the clear's physical order", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-sort-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    const demo = await bridgeDemoTable(a);
    const blockId = (await a.evaluate(
      (tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }),
      demo.id
    ))!;
    const ids = await a.evaluate(async (tableId) => {
      const schema = await window.__bridge!.describeTable(tableId);
      const idOf = (name: string) => schema.columns.find((column) => column.name === name)?.id ?? "";
      return { title: idOf("Title"), count: idOf("Count"), done: idOf("Done") };
    }, demo.id);
    const grid = a.locator(`[data-block-id='${blockId}']`);
    const titleCells = grid.locator(`[data-slot='docblocks/database-cell'][data-column-id='${ids.title}']`);
    await expect(titleCells).toHaveCount(3, SETTLE);
    // The physical order (no sort stands yet).
    await expect(titleCells).toHaveText(["First task", "Second task", "Third task"], SETTLE);

    const sortButton = grid.locator("[data-slot='docblocks/database-sort']");
    await expect(sortButton).not.toHaveAttribute("data-active", "true");
    await sortButton.click();
    const popover = a.locator("[data-slot='popover-content']", {
      has: a.locator("[data-slot='docblocks/sort-builder']"),
    });
    await expect(popover).toBeVisible(SETTLE);
    // The empty's stand + the add's key (the first column, ascending).
    await expect(popover.locator("[data-slot='docblocks/sort-empty']")).toHaveCount(1);
    await popover.locator("[data-slot='docblocks/sort-add']").click();
    const rows = popover.locator("[data-slot='docblocks/sort-row']");
    await expect(rows).toHaveCount(1, SETTLE);
    // The first key: the Done column (asc).
    await rows.first().locator("[data-slot='docblocks/sort-column']").click();
    await a.locator(`[data-slot='docblocks/sort-column-option'][data-column-id='${ids.done}']`).click();
    await expect(rows.first()).toHaveAttribute("data-column-id", ids.done, SETTLE);

    // The second key: the Count column, descending (the tie-break over Done).
    await popover.locator("[data-slot='docblocks/sort-add']").click();
    await expect(rows).toHaveCount(2, SETTLE);
    await rows.nth(1).locator("[data-slot='docblocks/sort-column']").click();
    await a.locator(`[data-slot='docblocks/sort-column-option'][data-column-id='${ids.count}']`).click();
    await rows.nth(1).locator("[data-slot='docblocks/sort-direction']").click();
    await expect(rows.nth(1)).toHaveAttribute("data-direction", "desc", SETTLE);

    await popover.locator("[data-slot='docblocks/sort-apply']").click();
    await expect(sortButton).toHaveAttribute("data-active", "true", SETTLE);
    // Done asc, then Count desc: the false rows stand Third (3) before First
    // (1); the true row stands last.
    await expect(titleCells).toHaveText(["Third task", "First task", "Second task"], SETTLE);
    const applied = await a.evaluate((id) => {
      const block = window.__paneDocs!.a!.toJSON().blocks[id];
      return block?.type === "database" ? block.attrs?.sort : null;
    }, blockId);
    expect(applied).toEqual([
      { columnId: ids.done, direction: "asc" },
      { columnId: ids.count, direction: "desc" },
    ]);

    // The keys reorder by the grip's drag (the first key is the primary
    // one): the Count key stands above the Done key.
    await sortButton.click();
    await expect(rows).toHaveCount(2, SETTLE);
    const firstBox = await rows.first().boundingBox();
    const gripBox = await rows.nth(1).locator("[data-slot='docblocks/sort-move']").boundingBox();
    expect(firstBox).not.toBeNull();
    expect(gripBox).not.toBeNull();
    await a.mouse.move(gripBox!.x + gripBox!.width / 2, gripBox!.y + gripBox!.height / 2);
    await a.mouse.down();
    await a.mouse.move(firstBox!.x + firstBox!.width / 2, firstBox!.y + 2, { steps: 8 });
    await a.mouse.up();
    await expect
      .poll(
        () => rows.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-column-id"))),
        SETTLE
      )
      .toEqual([ids.count, ids.done]);
    await popover.locator("[data-slot='docblocks/sort-apply']").click();
    // The Count desc now stands first: Third (3), Second (2), First (1).
    await expect(titleCells).toHaveText(["Third task", "Second task", "First task"], SETTLE);

    // The clear stands the physical order back.
    await sortButton.click();
    await popover.locator("[data-slot='docblocks/sort-clear']").click();
    await expect(popover.locator("[data-slot='docblocks/sort-empty']")).toHaveCount(1, SETTLE);
    await popover.locator("[data-slot='docblocks/sort-apply']").click();
    await expect(titleCells).toHaveText(["First task", "Second task", "Third task"], SETTLE);
    await expect(sortButton).not.toHaveAttribute("data-active", "true");
  } finally {
    await context.close();
  }
});
